/**
 * Enhanced Cluster Service
 *
 * Provides functionality for managing project clusters, including:
 * - Leader election with robust algorithms
 * - Heartbeat management with monitoring
 * - Distributed locking
 * - Failover handling
 * - Task management
 */

const LeaderElectionService = require('./cluster/LeaderElectionService')
const HeartbeatService = require('./cluster/HeartbeatService')
const FailoverService = require('./cluster/FailoverService')
const TaskManagementService = require('./cluster/TaskManagementService')

/**
 * Cluster Service class
 */
class ClusterService {
    constructor (app) {
        this.app = app
        this.db = app.db
        
        // Initialize component services
        this.leaderElectionService = new LeaderElectionService(this)
        this.heartbeatService = new HeartbeatService(this)
        this.failoverService = new FailoverService(this, this.leaderElectionService, this.heartbeatService)
        this.taskManagementService = new TaskManagementService(this)
    }

    /**
     * Initializes the cluster service for a project
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID
     */
    async initializeProjectCluster (projectId, nodeId) {
        try {
            // Initialize using the heartbeat service
            await this.heartbeatService.sendHeartbeat(projectId, nodeId)
            
            // Initialize task management for the project
            await this.taskManagementService.initializeProjectTasks(projectId, nodeId)
        } catch (error) {
            this.app.log.error('Error initializing project cluster:', error)
            throw error
        }
    }

    /**
     * Attempts to acquire leadership for a project using robust election algorithm
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID attempting to become leader
     * @param {object} options - Additional options
     * @returns {boolean} - True if leadership acquired, false otherwise
     */
    async acquireLeadership (projectId, nodeId, options = {}) {
        try {
            const electionResult = await this.leaderElectionService.performElection(
                projectId,
                nodeId,
                options
            )
            return electionResult.success
        } catch (error) {
            this.app.log.error('Error acquiring leadership:', error)
            throw error
        }
    }

    /**
     * Starts continuous heartbeat for a node
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID sending heartbeat
     * @param {object} options - Heartbeat options
     */
    async startHeartbeat (projectId, nodeId, options = {}) {
        try {
            await this.heartbeatService.startHeartbeat(projectId, nodeId, options)
        } catch (error) {
            this.app.log.error('Error starting heartbeat:', error)
            throw error
        }
    }

    /**
     * Stops heartbeat for a project
     * @param {string} projectId - The project ID
     */
    stopHeartbeat (projectId) {
        try {
            this.heartbeatService.stopHeartbeat(projectId)
        } catch (error) {
            this.app.log.error('Error stopping heartbeat:', error)
        }
    }

    /**
     * Updates the heartbeat for a node
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID sending heartbeat
     * @returns {boolean} - True if heartbeat was updated successfully
     */
    async sendHeartbeat (projectId, nodeId) {
        try {
            return await this.heartbeatService.sendHeartbeat(projectId, nodeId)
        } catch (error) {
            this.app.log.error('Error sending heartbeat:', error)
            throw error
        }
    }

    /**
     * Sets up automatic leader election monitoring for a project
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID
     * @param {object} options - Election options
     */
    async startLeaderElectionMonitoring (projectId, nodeId, options = {}) {
        // In the new architecture, election monitoring is handled by the individual services
        // when needed, rather than as a separate continuous process
        this.app.log.info(`Election monitoring concept updated for project ${projectId}`)
    }

    /**
     * Stops leader election monitoring for a project
     * @param {string} projectId - The project ID
     */
    stopLeaderElectionMonitoring (projectId) {
        // In the new architecture, this is handled by the individual services
        this.app.log.info(`Election monitoring stopped for project ${projectId}`)
    }

    /**
     * Checks if the current node is the leader for a project
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID to check
     * @returns {boolean} - True if the node is the leader
     */
    async isLeader (projectId, nodeId) {
        try {
            const status = await this.getClusterStatus(projectId)
            return status.leader_node_id === nodeId && status.is_leader_alive
        } catch (error) {
            this.app.log.error('Error checking if node is leader:', error)
            throw error
        }
    }

    /**
     * Gets the current cluster status for a project
     * @param {string} projectId - The project ID
     * @returns {object} - Cluster status object
     */
    async getClusterStatus (projectId) {
        try {
            return await this.leaderElectionService.clusterService.getClusterStatus(projectId)
        } catch (error) {
            this.app.log.error('Error getting cluster status:', error)
            throw error
        }
    }

    /**
     * Starts failover monitoring for a project
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID
     * @param {object} options - Failover monitoring options
     */
    async startFailoverMonitoring (projectId, nodeId, options = {}) {
        try {
            await this.failoverService.startFailoverMonitoring(projectId, nodeId, options)
        } catch (error) {
            this.app.log.error('Error starting failover monitoring:', error)
            throw error
        }
    }

    /**
     * Initiates failover for a project
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID initiating failover
     * @param {object} options - Failover options
     * @returns {object} - Election result
     */
    async initiateFailover (projectId, nodeId, options = {}) {
        try {
            return await this.failoverService.initiateFailover(projectId, nodeId, options)
        } catch (error) {
            this.app.log.error('Error initiating failover:', error)
            throw error
        }
    }

    /**
     * Releases leadership for a project gracefully
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID releasing leadership
     * @returns {boolean} - True if leadership was released successfully
     */
    async releaseLeadership (projectId, nodeId) {
        try {
            return await this.db.models.ProjectClusterStatus.update({
                leader_node_id: null,
                leader_node_started_at: null
            }, {
                where: { 
                    project_id: projectId,
                    leader_node_id: nodeId
                }
            }).then(result => result[0] > 0)
        } catch (error) {
            this.app.log.error('Error releasing leadership:', error)
            throw error
        }
    }

    /**
     * Gets all known nodes for a project (nodes that have sent heartbeats)
     * @param {string} projectId - The project ID
     * @returns {Array} - Array of node IDs
     */
    async getClusterNodes (projectId) {
        try {
            const heartbeatStatus = await this.heartbeatService.getHeartbeatStatus(projectId)
            return heartbeatStatus.nodes.map(node => node.id)
        } catch (error) {
            this.app.log.error('Error getting cluster nodes:', error)
            throw error
        }
    }

    /**
     * Gets the heartbeat status for a project
     * @param {string} projectId - The project ID
     * @returns {object} - Heartbeat status object
     */
    async getHeartbeatStatus (projectId) {
        try {
            return await this.heartbeatService.getHeartbeatStatus(projectId)
        } catch (error) {
            this.app.log.error('Error getting heartbeat status:', error)
            throw error
        }
    }

    /**
     * Gets the failover status for a project
     * @param {string} projectId - The project ID
     * @returns {object} - Failover status object
     */
    async getFailoverStatus (projectId) {
        try {
            return await this.failoverService.getFailoverStatus(projectId)
        } catch (error) {
            this.app.log.error('Error getting failover status:', error)
            throw error
        }
    }

    /**
     * Checks if tasks should run on this node for a project
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID
     * @returns {boolean} - True if tasks should run
     */
    async shouldTasksRun (projectId, nodeId) {
        try {
            return await this.taskManagementService.shouldTasksRun(projectId, nodeId)
        } catch (error) {
            this.app.log.error('Error checking if tasks should run:', error)
            return false
        }
    }

    /**
     * Identifies scheduled tasks in Node-RED flows
     * @param {object} flows - Node-RED flows object
     * @returns {Array} - Array of scheduled tasks
     */
    identifyScheduledTasks (flows) {
        try {
            return this.taskManagementService.identifyScheduledTasks(flows)
        } catch (error) {
            this.app.log.error('Error identifying scheduled tasks:', error)
            return []
        }
    }

    /**
     * Registers a task with the management system
     * @param {string} projectId - The project ID
     * @param {object} task - The task to register
     * @returns {boolean} - True if registration was successful
     */
    registerTask (projectId, task) {
        try {
            return this.taskManagementService.registerTask(projectId, task)
        } catch (error) {
            this.app.log.error('Error registering task:', error)
            return false
        }
    }

    /**
     * Gets the current task state for a project
     * @param {string} projectId - The project ID
     * @returns {object} - Task state object
     */
    getProjectTaskState (projectId) {
        try {
            return this.taskManagementService.getProjectTaskState(projectId)
        } catch (error) {
            this.app.log.error('Error getting project task state:', error)
            return null
        }
    }

    /**
     * Monitors flows for changes and updates task registration
     * @param {string} projectId - The project ID
     * @param {object} flows - Node-RED flows object
     */
    async monitorFlowChanges (projectId, flows) {
        try {
            return await this.taskManagementService.monitorFlowChanges(projectId, flows)
        } catch (error) {
            this.app.log.error('Error monitoring flow changes:', error)
        }
    }

    /**
     * Starts heartbeat monitoring for a project
     * @param {string} projectId - The project ID
     * @param {object} options - Monitoring options
     */
    async startHeartbeatMonitoring (projectId, options = {}) {
        try {
            await this.heartbeatService.startHeartbeatMonitoring(projectId, options)
        } catch (error) {
            this.app.log.error('Error starting heartbeat monitoring:', error)
            throw error
        }
    }

    /**
     * Stops heartbeat monitoring for a project
     * @param {string} projectId - The project ID
     */
    stopHeartbeatMonitoring (projectId) {
        try {
            this.heartbeatService.stopHeartbeatMonitoring(projectId)
        } catch (error) {
            this.app.log.error('Error stopping heartbeat monitoring:', error)
        }
    }

    /**
     * Gracefully shuts down the cluster service, stopping all timers
     */
    shutdown () {
        try {
            this.leaderElectionService.shutdown ? this.leaderElectionService.shutdown() : null
            this.heartbeatService.shutdown()
            this.failoverService.shutdown()
            this.taskManagementService.shutdown()
        } catch (error) {
            this.app.log.error('Error during cluster service shutdown:', error)
        }
    }
}

module.exports = ClusterService