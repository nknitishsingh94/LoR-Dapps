const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("LetterOfRecommendation", function () {
  let lor;
  let owner;
  let approver1;
  let student1;
  let otherUser;

  beforeEach(async function () {
    [owner, approver1, student1, otherUser] = await ethers.getSigners();
    const LoRFactory = await ethers.getContractFactory("LetterOfRecommendation");
    lor = await LoRFactory.deploy();
    await lor.waitForDeployment();
  });

  describe("Deployment & Approver Management", function () {
    it("sets the deployer as owner and initial authorized approver", async function () {
      expect(await lor.owner()).to.equal(owner.address);
      expect(await lor.isApprover(owner.address)).to.equal(true);
      expect(await lor.studentCount()).to.equal(0n);
    });

    it("allows owner to authorize and deauthorize approvers", async function () {
      expect(await lor.isApprover(approver1.address)).to.equal(false);

      await expect(lor.authorizeApprover(approver1.address))
        .to.emit(lor, "ApproverAuthorized")
        .withArgs(approver1.address, owner.address);

      expect(await lor.isApprover(approver1.address)).to.equal(true);

      await expect(lor.deauthorizeApprover(approver1.address))
        .to.emit(lor, "ApproverDeauthorized")
        .withArgs(approver1.address, owner.address);

      expect(await lor.isApprover(approver1.address)).to.equal(false);
    });

    it("prevents non-owners from authorizing or deauthorizing approvers", async function () {
      await expect(
        lor.connect(otherUser).authorizeApprover(approver1.address)
      ).to.be.revertedWith("Only contract owner can perform this action");

      await lor.authorizeApprover(approver1.address);

      await expect(
        lor.connect(otherUser).deauthorizeApprover(approver1.address)
      ).to.be.revertedWith("Only contract owner can perform this action");
    });

    it("validates zero address and duplicate authorize/deauthorize calls", async function () {
      await expect(
        lor.authorizeApprover(ethers.ZeroAddress)
      ).to.be.revertedWith("Invalid approver address");

      await expect(
        lor.authorizeApprover(owner.address)
      ).to.be.revertedWith("Address is already authorized");

      await expect(
        lor.deauthorizeApprover(approver1.address)
      ).to.be.revertedWith("Address is not an authorized approver");
    });
  });

  describe("Student Registration", function () {
    it("adds a student and retrieves details accurately", async function () {
      await expect(
        lor
          .connect(student1)
          .addStudent("Alice Johnson", "B.Tech Computer Science", "alice@university.edu")
      )
        .to.emit(lor, "StudentAdded")
        .withArgs(
          1n,
          "Alice Johnson",
          "B.Tech Computer Science",
          "alice@university.edu",
          student1.address
        );

      expect(await lor.getStudentCount()).to.equal(1n);

      const s = await lor.getStudent(1n);
      expect(s.id).to.equal(1n);
      expect(s.name).to.equal("Alice Johnson");
      expect(s.course).to.equal("B.Tech Computer Science");
      expect(s.email).to.equal("alice@university.edu");
      expect(s.studentAddress).to.equal(student1.address);
      expect(s.recommendationRequested).to.equal(false);
      expect(s.recommendationApproved).to.equal(false);
      expect(s.approvedBy).to.equal(ethers.ZeroAddress);
      expect(s.lorIpfsHash).to.equal("");
      expect(await lor.getRecommendationStatus(1n)).to.equal("Not Requested");
    });

    it("rejects empty name, course, or email", async function () {
      await expect(
        lor.addStudent("", "CS", "a@b.com")
      ).to.be.revertedWith("Name cannot be empty");

      await expect(
        lor.addStudent("Alice", "", "a@b.com")
      ).to.be.revertedWith("Course cannot be empty");

      await expect(
        lor.addStudent("Alice", "CS", "")
      ).to.be.revertedWith("Email cannot be empty");
    });

    it("reverts when fetching a non-existent student", async function () {
      await expect(lor.getStudent(0n)).to.be.revertedWith("Student does not exist");
      await expect(lor.getStudent(99n)).to.be.revertedWith("Student does not exist");
    });

    it("returns all students via getAllStudents", async function () {
      await lor.addStudent("Alice", "CS", "alice@uni.edu");
      await lor.addStudent("Bob", "ECE", "bob@uni.edu");

      const all = await lor.getAllStudents();
      expect(all.length).to.equal(2);
      expect(all[0].name).to.equal("Alice");
      expect(all[1].name).to.equal("Bob");
    });
  });

  describe("Requesting & Approving Recommendations", function () {
    beforeEach(async function () {
      await lor
        .connect(student1)
        .addStudent("Alice Johnson", "M.S. AI", "alice@university.edu");
      await lor.authorizeApprover(approver1.address);
    });

    it("allows requesting a recommendation and updates status", async function () {
      await expect(lor.connect(student1).requestRecommendation(1n))
        .to.emit(lor, "RecommendationRequested");

      const s = await lor.getStudent(1n);
      expect(s.recommendationRequested).to.equal(true);
      expect(s.recommendationApproved).to.equal(false);
      expect(s.requestedAt).to.be.gt(0n);
      expect(await lor.getRecommendationStatus(1n)).to.equal("Pending Approval");
    });

    it("prevents duplicate recommendation requests", async function () {
      await lor.requestRecommendation(1n);
      await expect(lor.requestRecommendation(1n)).to.be.revertedWith(
        "Recommendation already requested"
      );
    });

    it("allows an authorized approver to approve a requested recommendation", async function () {
      await lor.connect(student1).requestRecommendation(1n);

      await expect(lor.connect(approver1).approveRecommendation(1n))
        .to.emit(lor, "RecommendationApproved");

      const s = await lor.getStudent(1n);
      expect(s.recommendationApproved).to.equal(true);
      expect(s.approvedBy).to.equal(approver1.address);
      expect(s.approvedAt).to.be.gt(0n);
      expect(await lor.getRecommendationStatus(1n)).to.equal("Approved");
    });

    it("supports approving with an IPFS hash", async function () {
      await lor.connect(student1).requestRecommendation(1n);
      const sampleCid = "ipfs://QmExampleHash123456789";

      await expect(
        lor.connect(approver1).approveRecommendationWithIPFS(1n, sampleCid)
      ).to.emit(lor, "RecommendationApproved");

      const s = await lor.getStudent(1n);
      expect(s.recommendationApproved).to.equal(true);
      expect(s.lorIpfsHash).to.equal(sampleCid);
    });

    it("blocks unauthorized users and deauthorized approvers from approving", async function () {
      await lor.connect(student1).requestRecommendation(1n);

      await expect(
        lor.connect(otherUser).approveRecommendation(1n)
      ).to.be.revertedWith("Caller is not an authorized approver");

      await lor.deauthorizeApprover(approver1.address);

      await expect(
        lor.connect(approver1).approveRecommendation(1n)
      ).to.be.revertedWith("Caller is not an authorized approver");
    });

    it("prevents approving before request or approving twice", async function () {
      await expect(
        lor.connect(approver1).approveRecommendation(1n)
      ).to.be.revertedWith("Recommendation has not been requested");

      await lor.requestRecommendation(1n);
      await lor.connect(approver1).approveRecommendation(1n);

      await expect(
        lor.connect(approver1).approveRecommendation(1n)
      ).to.be.revertedWith("Recommendation already approved");
    });
  });
});
