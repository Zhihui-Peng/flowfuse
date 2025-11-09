/**
 * Model for managing cluster status of projects
 */

const { DataTypes, literal } = require('sequelize')

module.exports = {
    name: 'ProjectClusterStatus',
    schema: {
        id: {
            type: DataTypes.BIGINT,
            primaryKey: true,
            autoIncrement: true
        },
        project_id: {
            type: DataTypes.UUID,
            allowNull: false,
            references: {
                model: 'Projects',
                key: 'id'
            },
            onDelete: 'CASCADE',
            onUpdate: 'CASCADE',
            unique: true // Each project can have only one cluster status
        },
        leader_node_id: {
            type: DataTypes.STRING,
            allowNull: true, // NULL if no leader is selected
            comment: 'ID of the current leader node'
        },
        leader_node_started_at: {
            type: DataTypes.DATE,
            allowNull: true,
            comment: 'Timestamp when the current leader started'
        },
        heartbeat_timestamp: {
            type: DataTypes.DATE,
            allowNull: true,
            comment: 'Timestamp of the last heartbeat from the leader'
        },
        cluster_config: {
            type: DataTypes.JSON,
            allowNull: true,
            comment: 'JSON configuration for cluster behavior'
        },
        last_heartbeat_from: {
            type: DataTypes.STRING,
            allowNull: true,
            comment: 'Node ID that sent the last heartbeat'
        }
    },
    options: {
        tableName: 'project_cluster_status',
        timestamps: true, // adds createdAt and updatedAt
        indexes: [
            {
                unique: true,
                fields: ['project_id']
            },
            {
                fields: ['leader_node_id']
            },
            {
                fields: ['heartbeat_timestamp']
            }
        ]
    }
}