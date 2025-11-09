<template>
  <div class="ff-cluster-status" v-if="showClusterStatus">
    <div class="ff-cluster-status-header">
      <h3>Cluster Status</h3>
      <ff-button 
        :disabled="loading" 
        size="small" 
        @click="refreshStatus"
        data-action="refresh-cluster-status"
      >
        <template #icon>
          <RefreshIcon />
        </template>
      </ff-button>
    </div>
    
    <div class="ff-cluster-status-content">
      <div v-if="loading" class="ff-cluster-status-loading">
        <SpinnerIcon class="ff-spinner" />
        Loading cluster status...
      </div>
      
      <div v-else-if="error" class="ff-cluster-status-error">
        {{ error }}
      </div>
      
      <div v-else-if="clusterStatus" class="ff-cluster-status-info">
        <div class="ff-cluster-status-main">
          <div class="ff-cluster-status-item">
            <label>Leader Node:</label>
            <span 
              :class="{
                'leader': isLeaderNode,
                'not-leader': !isLeaderNode,
                'unknown': !clusterStatus.leader_node_id
              }"
            >
              <CheckCircleIcon v-if="isLeaderNode" class="ff-icon success" />
              <XCircleIcon v-else-if="!clusterStatus.leader_node_id" class="ff-icon unknown" />
              <ExclamationCircleIcon v-else class="ff-icon warning" />
              {{ clusterStatus.leader_node_id || 'No Leader' }}
            </span>
          </div>
          
          <div class="ff-cluster-status-item">
            <label>Status:</label>
            <span :class="statusClass">
              <CheckCircleIcon v-if="statusIsHealthy" class="ff-icon success" />
              <ExclamationCircleIcon v-else class="ff-icon warning" />
              {{ statusText }}
            </span>
          </div>
          
          <div class="ff-cluster-status-item">
            <label>Last Heartbeat:</label>
            <span>{{ formattedLastHeartbeat }}</span>
          </div>
        </div>
        
        <div class="ff-cluster-status-actions" v-if="showActions">
          <ff-button 
            kind="secondary" 
            size="small"
            :disabled="!clusterStatus.leader_node_id || isLeaderNode"
            @click="acquireLeadership"
            data-action="acquire-leadership"
          >
            Become Leader
          </ff-button>
          
          <ff-button 
            kind="secondary" 
            size="small"
            :disabled="!isLeaderNode"
            @click="releaseLeadership"
            data-action="release-leadership"
          >
            Release Leadership
          </ff-button>
        </div>
      </div>
      
      <div v-else class="ff-cluster-status-no-data">
        No cluster data available
      </div>
    </div>
  </div>
</template>

<script>
import { CheckCircleIcon, ExclamationCircleIcon, XCircleIcon, RefreshIcon, CogIcon } from '@heroicons/vue/outline'
import SpinnerIcon from '@/components/SpinnerIcon.vue'
import FfButton from '@/ui-components/Button.vue'
import projectApi from '@/api/project'

export default {
  name: 'ClusterStatus',
  components: {
    CheckCircleIcon,
    ExclamationCircleIcon,
    XCircleIcon,
    RefreshIcon,
    CogIcon,
    SpinnerIcon,
    FfButton
  },
  props: {
    projectId: {
      type: String,
      required: true
    },
    showClusterStatus: {
      type: Boolean,
      default: true
    },
    showActions: {
      type: Boolean,
      default: true
    }
  },
  data () {
    return {
      loading: false,
      error: null,
      clusterStatus: null,
      refreshInterval: null
    }
  },
  computed: {
    isLeaderNode () {
      return this.clusterStatus && 
             this.clusterStatus.leader_node_id && 
             this.clusterStatus.leader_node_id === this.nodeId
    },
    statusIsHealthy () {
      return this.clusterStatus && this.clusterStatus.is_leader_alive
    },
    statusText () {
      if (!this.clusterStatus) return 'Unknown'
      if (this.clusterStatus.is_leader_alive) return 'Healthy'
      return 'Unhealthy'
    },
    statusClass () {
      if (!this.clusterStatus) return 'unknown'
      return this.clusterStatus.is_leader_alive ? 'healthy' : 'unhealthy'
    },
    formattedLastHeartbeat () {
      if (!this.clusterStatus?.last_heartbeat) return 'Unknown'
      return new Date(this.clusterStatus.last_heartbeat).toLocaleString()
    },
    nodeId () {
      // In a real implementation, this would come from app configuration
      return 'default-node'
    }
  },
  async mounted () {
    await this.loadClusterStatus()
    
    // Set up auto-refresh every 10 seconds
    this.refreshInterval = setInterval(() => {
      this.loadClusterStatus()
    }, 10000)
  },
  beforeUnmount () {
    if (this.refreshInterval) {
      clearInterval(this.refreshInterval)
    }
  },
  methods: {
    async loadClusterStatus () {
      this.loading = true
      this.error = null
      
      try {
        const response = await projectApi.getClusterStatus(this.projectId)
        this.clusterStatus = response
      } catch (err) {
        this.error = err.response?.data?.error || 'Failed to load cluster status'
        console.error('Failed to load cluster status:', err)
      } finally {
        this.loading = false
      }
    },
    async refreshStatus () {
      await this.loadClusterStatus()
    },
    async acquireLeadership () {
      try {
        await projectApi.acquireLeadership(this.projectId, { nodeId: this.nodeId })
        await this.loadClusterStatus()
      } catch (err) {
        this.error = err.response?.data?.error || 'Failed to acquire leadership'
        console.error('Failed to acquire leadership:', err)
      }
    },
    async releaseLeadership () {
      try {
        await projectApi.releaseLeadership(this.projectId, { nodeId: this.nodeId })
        await this.loadClusterStatus()
      } catch (err) {
        this.error = err.response?.data?.error || 'Failed to release leadership'
        console.error('Failed to release leadership:', err)
      }
    }
  }
}
</script>

<style scoped>
.ff-cluster-status {
  @apply bg-white rounded-lg shadow p-4 mb-4;
}

.ff-cluster-status-header {
  @apply flex justify-between items-center mb-3;
}

.ff-cluster-status-header h3 {
  @apply text-lg font-medium text-gray-900;
}

.ff-cluster-status-content {
  @apply min-h-[60px];
}

.ff-cluster-status-loading {
  @apply flex items-center justify-center text-gray-500;
}

.ff-cluster-status-error {
  @apply text-red-600 bg-red-50 p-2 rounded text-sm;
}

.ff-cluster-status-info {
  @apply space-y-3;
}

.ff-cluster-status-main {
  @apply grid grid-cols-1 md:grid-cols-3 gap-4;
}

.ff-cluster-status-item {
  @apply flex flex-col;
}

.ff-cluster-status-item label {
  @apply text-xs font-medium text-gray-500 uppercase tracking-wide mb-1;
}

.ff-cluster-status-item span {
  @apply font-medium flex items-center;
}

.ff-cluster-status-item span.leader {
  @apply text-green-600;
}

.ff-cluster-status-item span.not-leader {
  @apply text-gray-700;
}

.ff-cluster-status-item span.unknown {
  @apply text-gray-400;
}

.ff-cluster-status-item span.healthy {
  @apply text-green-600;
}

.ff-cluster-status-item span.unhealthy {
  @apply text-red-600;
}

.ff-cluster-status-actions {
  @apply flex space-x-2 pt-2 border-t border-gray-200;
}

.ff-spinner {
  @apply h-4 w-4 animate-spin mr-2;
}

.ff-icon {
  @apply h-4 w-4 mr-1;
}

.ff-icon.success {
  @apply text-green-500;
}

.ff-icon.warning {
  @apply text-yellow-500;
}

.ff-icon.unknown {
  @apply text-gray-400;
}
</style>