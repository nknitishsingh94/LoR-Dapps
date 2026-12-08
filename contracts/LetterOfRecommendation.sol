// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title LetterOfRecommendation
 * @notice Decentralized application contract for managing student records,
 *         Letter of Recommendation (LoR) requests, and authorized faculty approvals.
 */
contract LetterOfRecommendation {
    struct Student {
        uint256 id;
        string name;
        string course;
        string email;
        address studentAddress;
        bool recommendationRequested;
        bool recommendationApproved;
        address approvedBy;
        uint256 requestedAt;
        uint256 approvedAt;
        string lorIpfsHash;
    }

    address public owner;
    uint256 public studentCount;

    mapping(uint256 => Student) private students;
    mapping(address => bool) public authorizedApprovers;

    event StudentAdded(
        uint256 indexed studentId,
        string name,
        string course,
        string email,
        address indexed addedBy
    );
    event RecommendationRequested(
        uint256 indexed studentId,
        address indexed requestedBy,
        uint256 timestamp
    );
    event RecommendationApproved(
        uint256 indexed studentId,
        address indexed approver,
        uint256 timestamp,
        string lorIpfsHash
    );
    event ApproverAuthorized(address indexed approver, address indexed authorizedBy);
    event ApproverDeauthorized(address indexed approver, address indexed deauthorizedBy);

    modifier onlyOwner() {
        require(msg.sender == owner, "Only contract owner can perform this action");
        _;
    }

    modifier onlyAuthorizedApprover() {
        require(
            authorizedApprovers[msg.sender],
            "Caller is not an authorized approver"
        );
        _;
    }

    modifier studentExists(uint256 _studentId) {
        require(
            _studentId > 0 && _studentId <= studentCount,
            "Student does not exist"
        );
        _;
    }

    constructor() {
        owner = msg.sender;
        authorizedApprovers[msg.sender] = true;
        emit ApproverAuthorized(msg.sender, msg.sender);
    }

    /**
     * @notice Authorize an address (e.g., faculty member) to approve LoR requests.
     */
    function authorizeApprover(address _approver) external onlyOwner {
        require(_approver != address(0), "Invalid approver address");
        require(!authorizedApprovers[_approver], "Address is already authorized");

        authorizedApprovers[_approver] = true;
        emit ApproverAuthorized(_approver, msg.sender);
    }

    /**
     * @notice Revoke approval permissions from an address.
     */
    function deauthorizeApprover(address _approver) external onlyOwner {
        require(_approver != address(0), "Invalid approver address");
        require(authorizedApprovers[_approver], "Address is not an authorized approver");

        authorizedApprovers[_approver] = false;
        emit ApproverDeauthorized(_approver, msg.sender);
    }

    /**
     * @notice Check whether an address is currently an authorized approver.
     */
    function isApprover(address _account) external view returns (bool) {
        return authorizedApprovers[_account];
    }

    /**
     * @notice Register a new student in the system.
     */
    function addStudent(
        string calldata _name,
        string calldata _course,
        string calldata _email
    ) external returns (uint256) {
        require(bytes(_name).length > 0, "Name cannot be empty");
        require(bytes(_course).length > 0, "Course cannot be empty");
        require(bytes(_email).length > 0, "Email cannot be empty");

        studentCount += 1;
        uint256 newStudentId = studentCount;

        students[newStudentId] = Student({
            id: newStudentId,
            name: _name,
            course: _course,
            email: _email,
            studentAddress: msg.sender,
            recommendationRequested: false,
            recommendationApproved: false,
            approvedBy: address(0),
            requestedAt: 0,
            approvedAt: 0,
            lorIpfsHash: ""
        });

        emit StudentAdded(newStudentId, _name, _course, _email, msg.sender);
        return newStudentId;
    }

    /**
     * @notice Submit a Letter of Recommendation request for an existing student.
     */
    function requestRecommendation(uint256 _studentId)
        external
        studentExists(_studentId)
    {
        Student storage student = students[_studentId];
        require(!student.recommendationRequested, "Recommendation already requested");
        require(!student.recommendationApproved, "Recommendation already approved");

        student.recommendationRequested = true;
        student.requestedAt = block.timestamp;

        emit RecommendationRequested(_studentId, msg.sender, block.timestamp);
    }

    /**
     * @notice Approve a pending Letter of Recommendation request (authorized approvers only).
     */
    function approveRecommendation(uint256 _studentId)
        external
        onlyAuthorizedApprover
        studentExists(_studentId)
    {
        _approve(_studentId, "");
    }

    /**
     * @notice Approve a pending LoR request and attach an optional IPFS CID / URI.
     */
    function approveRecommendationWithIPFS(
        uint256 _studentId,
        string calldata _lorIpfsHash
    ) external onlyAuthorizedApprover studentExists(_studentId) {
        require(bytes(_lorIpfsHash).length > 0, "IPFS hash cannot be empty");
        _approve(_studentId, _lorIpfsHash);
    }

    function _approve(uint256 _studentId, string memory _lorIpfsHash) internal {
        Student storage student = students[_studentId];
        require(student.recommendationRequested, "Recommendation has not been requested");
        require(!student.recommendationApproved, "Recommendation already approved");

        student.recommendationApproved = true;
        student.approvedBy = msg.sender;
        student.approvedAt = block.timestamp;
        if (bytes(_lorIpfsHash).length > 0) {
            student.lorIpfsHash = _lorIpfsHash;
        }

        emit RecommendationApproved(
            _studentId,
            msg.sender,
            block.timestamp,
            student.lorIpfsHash
        );
    }

    /**
     * @notice Retrieve full details for a given student ID.
     */
    function getStudent(uint256 _studentId)
        external
        view
        studentExists(_studentId)
        returns (
            uint256 id,
            string memory name,
            string memory course,
            string memory email,
            address studentAddress,
            bool recommendationRequested,
            bool recommendationApproved,
            address approvedBy,
            uint256 requestedAt,
            uint256 approvedAt,
            string memory lorIpfsHash
        )
    {
        Student storage s = students[_studentId];
        return (
            s.id,
            s.name,
            s.course,
            s.email,
            s.studentAddress,
            s.recommendationRequested,
            s.recommendationApproved,
            s.approvedBy,
            s.requestedAt,
            s.approvedAt,
            s.lorIpfsHash
        );
    }

    /**
     * @notice Return all registered students for convenient frontend listing.
     */
    function getAllStudents() external view returns (Student[] memory) {
        Student[] memory list = new Student[](studentCount);
        for (uint256 i = 1; i <= studentCount; i++) {
            list[i - 1] = students[i];
        }
        return list;
    }

    /**
     * @notice Return total number of registered students.
     */
    function getStudentCount() external view returns (uint256) {
        return studentCount;
    }

    /**
     * @notice Return human-readable recommendation status for a student.
     */
    function getRecommendationStatus(uint256 _studentId)
        external
        view
        studentExists(_studentId)
        returns (string memory)
    {
        Student storage s = students[_studentId];
        if (s.recommendationApproved) {
            return "Approved";
        }
        if (s.recommendationRequested) {
            return "Pending Approval";
        }
        return "Not Requested";
    }
}
