/**
 * Task Management Service
 *
 * Manages Node-RED scheduled tasks to ensure they only run on the leader node
 */

class TaskManagementService {
    constructor (clusterService) {
        this.clusterService = clusterService
        this.app = clusterService.app
        this.db = clusterService.db

        // Store active task managers for each project
        this.taskManagers = new Map()
        
        // Store project-specific task states
        this.projectTaskStates = new Map()
    }

    /**
     * Initializes task management for a project
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID
     */
    async initializeProjectTasks(projectId, nodeId) {
        try {
            // Set up task management for the project
            if (!this.projectTaskStates.has(projectId)) {
                this.projectTaskStates.set(projectId, {
                    nodeId: nodeId,
                    isLeader: false,
                    tasks: new Map(),
                    lastCheck: new Date()
                })
            }

            // Start monitoring leader status for this project
            await this._startLeaderMonitoring(projectId, nodeId)

            this.app.log.info(`Task management initialized for project ${projectId}`)
        } catch (error) {
            this.app.log.error(`Error initializing task management for project ${projectId}:`, error)
            throw error
        }
    }

    /**
     * Starts leader monitoring for a project to control task execution
     * @private
     */
    async _startLeaderMonitoring(projectId, nodeId) {
        // Clear any existing monitoring
        this._stopLeaderMonitoring(projectId)

        // Set up periodic check
        const timer = setInterval(async () => {
            try {
                const isLeader = await this.clusterService.isLeader(projectId, nodeId)
                const state = this.projectTaskStates.get(projectId)

                if (state) {
                    if (isLeader && !state.isLeader) {
                        // Became leader - activate tasks
                        this.app.log.info(`Node ${nodeId} became leader for project ${projectId}, activating tasks`)
                        await this._activateTasksForProject(projectId)
                    } else if (!isLeader && state.isLeader) {
                        // Lost leadership - deactivate tasks
                        this.app.log.info(`Node ${nodeId} lost leadership for project ${projectId}, deactivating tasks`)
                        await this._deactivateTasksForProject(projectId)
                    }

                    // Update state
                    state.isLeader = isLeader
                    state.lastCheck = new Date()
                }
            } catch (error) {
                this.app.log.error(`Error in leader monitoring for project ${projectId}:`, error)
            }
        }, 5000) // Check every 5 seconds

        // Store the timer
        if (!this.taskManagers.has(projectId)) {
            this.taskManagers.set(projectId, new Map())
        }
        this.taskManagers.get(projectId).set('leaderMonitor', timer)
    }

    /**
     * Stops leader monitoring for a project
     * @private
     */
    _stopLeaderMonitoring(projectId) {
        if (this.taskManagers.has(projectId)) {
            const timers = this.taskManagers.get(projectId)
            if (timers.has('leaderMonitor')) {
                clearInterval(timers.get('leaderMonitor'))
                timers.delete('leaderMonitor')
            }
        }
    }

    /**
     * Identifies scheduled tasks in Node-RED flows
     * @param {object} flows - Node-RED flows object
     * @returns {Array} - Array of scheduled tasks
     */
    identifyScheduledTasks(flows) {
        if (!flows || !Array.isArray(flows.flows)) {
            return []
        }

        const scheduledTasks = []

        // Look for nodes that represent scheduled tasks
        for (const node of flows.flows) {
            // Check for inject nodes with scheduled triggers
            if (node.type === 'inject' && node.schedule && node.crontab) {
                scheduledTasks.push({
                    id: node.id,
                    type: 'inject-schedule',
                    name: node.name || `Inject Task ${node.id}`,
                    crontab: node.crontab,
                    schedule: node.schedule,
                    enabled: node.active !== false
                })
            }
            // Check for complete nodes with scheduled triggers
            else if (node.type === 'complete' && node.trigger === 'interval') {
                scheduledTasks.push({
                    id: node.id,
                    type: 'complete-interval',
                    name: node.name || `Complete Task ${node.id}`,
                    interval: node.interval,
                    enabled: node.active !== false
                })
            }
            // Check for other scheduled node types that might exist
            else if (node.type === 'schedule' || node.type === 'cron' || node.type.includes('schedule')) {
                scheduledTasks.push({
                    id: node.id,
                    type: node.type,
                    name: node.name || `Scheduled Task ${node.id}`,
                    config: node,
                    enabled: node.active !== false
                })
            }
        }

        return scheduledTasks
    }

    /**
     * Activates tasks for a project (when node becomes leader)
     * @private
     */
    async _activateTasksForProject(projectId) {
        try {
            // In a real implementation, this would communicate with the Node-RED runtime
            // to activate scheduled tasks for this project
            const state = this.projectTaskStates.get(projectId)
            if (!state) return

            // Get current flows for the project to identify tasks
            // This is a mock implementation - in reality, you'd need to interface with Node-RED runtime
            this.app.log.info(`Activating scheduled tasks for project ${projectId}`)

            // Update state to reflect active tasks
            state.tasks.forEach(task => {
                task.active = true
            })

            // Emit event that tasks are now active
            this.app.log.info(`All scheduled tasks activated for project ${projectId}`)
        } catch (error) {
            this.app.log.error(`Error activating tasks for project ${projectId}:`, error)
        }
    }

    /**
     * Deactivates tasks for a project (when node loses leadership)
     * @private
     */
    async _deactivateTasksForProject(projectId) {
        try {
            // In a real implementation, this would communicate with the Node-RED runtime
            // to deactivate scheduled tasks for this project
            const state = this.projectTaskStates.get(projectId)
            if (!state) return

            this.app.log.info(`Deactivating scheduled tasks for project ${projectId}`)

            // Update state to reflect inactive tasks
            state.tasks.forEach(task => {
                task.active = false
            })

            // Emit event that tasks are now inactive
            this.app.log.info(`All scheduled tasks deactivated for project ${projectId}`)
        } catch (error) {
            this.app.log.error(`Error deactivating tasks for project ${projectId}:`, error)
        }
    }

    /**
     * Checks if a project's tasks should be active based on leadership status
     */
    async shouldTasksRun(projectId, nodeId) {
        try {
            const isLeader = await this.clusterService.isLeader(projectId, nodeId)
            return isLeader
        } catch (error) {
            this.app.log.error(`Error checking task run status for project ${projectId}:`, error)
            return false // Default to not running if there's an error
        }
    }

    /**
     * Gets the current task state for a project
     */
    getProjectTaskState(projectId) {
        return this.projectTaskStates.get(projectId) || null
    }

    /**
     * Registers a new task with the management system
     */
    registerTask(projectId, task) {
        const state = this.projectTaskStates.get(projectId)
        if (!state) {
            this.app.log.error(`Project state not initialized for project ${projectId}`)
            return false
        }

        // Add the task to the project's task map
        state.tasks.set(task.id, {
            ...task,
            registeredAt: new Date(),
            active: false // Default to inactive, will be activated if node is leader
        })

        this.app.log.debug(`Task ${task.id} registered for project ${projectId}`)

        return true
    }

    /**
     * Updates the status of a task
     */
    updateTaskStatus(projectId, taskId, newStatus) {
        const state = this.projectTaskStates.get(projectId)
        if (!state || !state.tasks.has(taskId)) {
            return false
        }

        const task = state.tasks.get(taskId)
        task.status = newStatus
        task.lastUpdate = new Date()

        return true
    }

    /**
     * Monitors flows for changes and updates task registration
     */
    async monitorFlowChanges(projectId, flows) {
        try {
            // Identify scheduled tasks in the current flows
            const currentTasks = this.identifyScheduledTasks(flows)
            const state = this.projectTaskStates.get(projectId)

            if (!state) {
                return
            }

            // Compare with previously registered tasks and update as needed
            const currentTaskIds = new Set(currentTasks.map(t => t.id))
            const registeredTaskIds = new Set(state.tasks.keys())

            // Remove tasks that no longer exist in flows
            for (const taskId of registeredTaskIds) {
                if (!currentTaskIds.has(taskId)) {
                    state.tasks.delete(taskId)
                    this.app.log.info(`Removed task ${taskId} as it no longer exists in flows for project ${projectId}`)
                }
            }

            // Register new tasks
            for (const task of currentTasks) {
                if (!registeredTaskIds.has(task.id)) {
                    this.registerTask(projectId, task)
                    this.app.log.info(`New task ${task.id} registered for project ${projectId}`)
                }
            }

            // Update existing task configs
            for (const task of currentTasks) {
                if (state.tasks.has(task.id)) {
                    const existingTask = state.tasks.get(task.id)
                    existingTask.config = task
                    existingTask.type = task.type
                    existingTask.name = task.name
                    existingTask.enabled = task.enabled
                }
            }
        } catch (error) {
            this.app.log.error(`Error monitoring flow changes for project ${projectId}:`, error)
        }
    }

    /**
     * Gracefully shuts down task management
     */
    shutdown() {
        // Stop all monitoring timers
        for (const [projectId, timers] of this.taskManagers) {
            for (const [timerName, timer] of timers) {
                clearInterval(timer)
            }
        }
        this.taskManagers.clear()
        this.projectTaskStates.clear()

        this.app.log.info('Task management service shut down')
    }
}

module.exports = TaskManagementService