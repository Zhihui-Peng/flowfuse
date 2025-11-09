/**
 * Node-RED Runtime Wrapper
 *
 * Wraps Node-RED runtime to control scheduled tasks based on cluster leadership
 */

class NodeRedRuntimeWrapper {
    constructor(app, clusterService) {
        this.app = app;
        this.clusterService = clusterService;
        this.runtime = null;
        this.projectId = null;
        this.nodeId = null;
        
        // Store the original timeout/inteval functions to override when needed
        this.originalSetTimeout = setTimeout;
        this.originalSetInterval = setInterval;
        this.originalClearTimeout = clearTimeout;
        this.originalClearInterval = clearInterval;
        
        // Track controlled timers
        this.controlledTimers = new Map();
    }

    /**
     * Initializes the runtime wrapper for a specific project
     */
    async initialize(projectId, nodeId, runtime) {
        this.projectId = projectId;
        this.nodeId = nodeId;
        this.runtime = runtime;

        // Monitor leadership status to control task execution
        await this._startLeadershipMonitoring();

        this.app.log.info(`Node-RED runtime wrapper initialized for project ${projectId}`);
    }

    /**
     * Starts monitoring leadership status to control task execution
     * @private
     */
    async _startLeadershipMonitoring() {
        // Check leadership status periodically
        const leadershipCheckInterval = setInterval(async () => {
            try {
                const shouldRunTasks = await this.clusterService.shouldTasksRun(
                    this.projectId, 
                    this.nodeId
                );

                if (shouldRunTasks) {
                    // Enable task execution
                    this._enableTaskExecution();
                } else {
                    // Disable task execution (except for critical system tasks)
                    this._disableTaskExecution();
                }
            } catch (error) {
                this.app.log.error(`Error in leadership monitoring:`, error);
            }
        }, 5000); // Check every 5 seconds
        
        // Store the interval for cleanup
        this.leadershipCheckInterval = leadershipCheckInterval;
    }

    /**
     * Enables task execution when node becomes leader
     * @private
     */
    _enableTaskExecution() {
        // Restore original timer functions
        global.setTimeout = this.originalSetTimeout;
        global.setInterval = this.originalSetInterval;
        global.clearTimeout = this.originalClearTimeout;
        global.clearInterval = this.originalClearInterval;

        // Restart any suspended timers
        this._resumeControlledTimers();

        this.app.log.debug(`Task execution enabled for project ${this.projectId}`);
    }

    /**
     * Disables task execution when node loses leadership
     * @private
     */
    _disableTaskExecution() {
        // Override timer functions to prevent new scheduled tasks
        global.setTimeout = this._controlledSetTimeout.bind(this);
        global.setInterval = this._controlledSetInterval.bind(this);
        global.clearTimeout = this.originalClearTimeout;
        global.clearInterval = this.originalClearInterval;

        // Suspend existing timers (except critical system ones)
        this._suspendControlledTimers();

        this.app.log.debug(`Task execution disabled for project ${this.projectId} (not leader)`);
    }

    /**
     * Controlled setTimeout that respects leadership status
     * @private
     */
    _controlledSetTimeout(callback, delay, ...args) {
        // Check if this is a scheduled task that should be controlled
        const taskId = `timeout_${Date.now()}_${Math.random()}`;
        
        // Only execute if we're the leader (this check happens when the timer fires)
        const timerId = this.originalSetTimeout(async () => {
            try {
                const isLeader = await this.clusterService.isLeader(
                    this.projectId, 
                    this.nodeId
                );
                
                if (isLeader) {
                    callback(...args);
                } else {
                    this.app.log.debug(`Skipping scheduled task execution for task ${taskId} - not leader`);
                }
            } catch (error) {
                this.app.log.error(`Error checking leadership in controlled timeout:`, error);
            } finally {
                // Remove from controlled timers
                this.controlledTimers.delete(taskId);
            }
        }, delay);

        // Track this timer for potential suspension
        this.controlledTimers.set(taskId, {
            type: 'timeout',
            id: timerId,
            callback: callback,
            delay: delay,
            args: args,
            originalId: timerId
        });

        return timerId;
    }

    /**
     * Controlled setInterval that respects leadership status
     * @private
     */
    _controlledSetInterval(callback, interval, ...args) {
        // Check if this is a scheduled task that should be controlled
        const taskId = `interval_${Date.now()}_${Math.random()}`;
        let intervalId = null;
        let executionCount = 0;

        // Create a wrapper function that checks leadership before execution
        const wrappedCallback = async () => {
            try {
                const isLeader = await this.clusterService.isLeader(
                    this.projectId, 
                    this.nodeId
                );
                
                if (isLeader) {
                    callback(...args);
                    executionCount++;
                } else {
                    this.app.log.debug(`Skipping scheduled task execution for task ${taskId} - not leader`);
                }
            } catch (error) {
                this.app.log.error(`Error checking leadership in controlled interval:`, error);
            }
        };

        // Create the actual interval
        intervalId = this.originalSetInterval(wrappedCallback, interval);

        // Track this interval for potential suspension
        this.controlledTimers.set(taskId, {
            type: 'interval',
            id: intervalId,
            callback: callback,
            interval: interval,
            args: args,
            originalId: intervalId,
            executionCount: executionCount
        });

        return intervalId;
    }

    /**
     * Suspends controlled timers when losing leadership
     * @private
     */
    _suspendControlledTimers() {
        for (const [taskId, timerInfo] of this.controlledTimers) {
            if (timerInfo.type === 'interval') {
                this.originalClearInterval(timerInfo.id);
                // Mark as suspended but keep the info for potential resumption
                timerInfo.suspended = true;
                timerInfo.suspendedAt = new Date();
            }
            // For timeouts, we can't really suspend them, but we control execution in the callback
        }
    }

    /**
     * Resumes controlled timers when gaining leadership
     * @private
     */
    _resumeControlledTimers() {
        for (const [taskId, timerInfo] of this.controlledTimers) {
            if (timerInfo.type === 'interval' && timerInfo.suspended) {
                // Recreate the interval since we can't resume a cleared one
                const newIntervalId = this.originalSetInterval(
                    timerInfo.callback.bind(null, ...timerInfo.args), 
                    timerInfo.interval
                );
                
                timerInfo.id = newIntervalId;
                timerInfo.suspended = false;
                timerInfo.originalId = newIntervalId;
                
                this.app.log.debug(`Resumed interval task ${taskId} for project ${this.projectId}`);
            }
        }
    }

    /**
     * Monitors Node-RED flow deployments to identify and control scheduled tasks
     */
    async monitorFlowDeployments(flowManager) {
        // This is where we would integrate with Node-RED's flow deployment events
        // to identify when scheduled tasks are deployed/changed
        
        if (flowManager && typeof flowManager.on === 'function') {
            // Listen for flow changes
            flowManager.on('flows:set', async (event) => {
                try {
                    // Identify scheduled tasks in the new flows
                    const scheduledTasks = this.clusterService.identifyScheduledTasks(event.flows);
                    
                    // Register these tasks with the cluster service
                    for (const task of scheduledTasks) {
                        this.clusterService.registerTask(this.projectId, task);
                        
                        this.app.log.info(
                            `Registered scheduled task ${task.id} for project ${this.projectId}`
                        );
                    }

                    // Update the cluster service with the flow changes
                    await this.clusterService.monitorFlowChanges(this.projectId, event.flows);
                } catch (error) {
                    this.app.log.error(`Error monitoring flow deployment:`, error);
                }
            });
        }
    }

    /**
     * Gets the current task state for the wrapped runtime
     */
    getTaskState() {
        return this.clusterService.getProjectTaskState(this.projectId);
    }

    /**
     * Shuts down the runtime wrapper
     */
    shutdown() {
        // Clear leadership check interval
        if (this.leadershipCheckInterval) {
            clearInterval(this.leadershipCheckInterval);
        }

        // Clear all controlled timers
        for (const [taskId, timerInfo] of this.controlledTimers) {
            if (timerInfo.type === 'interval') {
                this.originalClearInterval(timerInfo.id);
            } else if (timerInfo.type === 'timeout') {
                this.originalClearTimeout(timerInfo.id);
            }
        }
        this.controlledTimers.clear();

        // Restore original timer functions
        global.setTimeout = this.originalSetTimeout;
        global.setInterval = this.originalSetInterval;
        global.clearTimeout = this.originalClearTimeout;
        global.clearInterval = this.originalClearInterval;

        this.app.log.info(`Node-RED runtime wrapper shut down for project ${this.projectId}`);
    }
}

module.exports = NodeRedRuntimeWrapper;