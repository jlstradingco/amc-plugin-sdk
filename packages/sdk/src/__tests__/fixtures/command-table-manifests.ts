export const PRE_FIX_MANIFESTS = {
  dispatchQueue: {
    storage: {
      collections: {
        notes: { columns: { title: 'text', body: 'text' } },
        commands: {
          columns: {
            type: 'text',
            payload: 'json',
            status: 'text',
            createdAt: 'text',
            updatedAt: 'text'
          },
          indexes: ['status', 'createdAt']
        }
      }
    }
  },
  mailOutbox: {
    storage: {
      collections: {
        drafts: { columns: { subject: 'text', body: 'text', status: 'text' } },
        commands: {
          columns: {
            type: 'text',
            payloadJson: 'json',
            status: 'text',
            resultJson: 'json'
          },
          indexes: ['status']
        }
      }
    }
  },
  publishingQueue: {
    storage: {
      collections: {
        issues: { columns: { title: 'text', revision: 'integer', status: 'text' } },
        commands: {
          columns: { type: 'text', payload: 'json', status: 'text', result: 'json' },
          indexes: ['status']
        }
      }
    }
  },
  syncQueue: {
    storage: {
      collections: {
        entries: { columns: { key: 'text', data: 'json', status: 'text', savedAt: 'integer' } },
        commands: {
          columns: {
            type: 'text',
            payloadJson: 'json',
            status: 'text',
            resultJson: 'json',
            createdAt: 'text',
            updatedAt: 'text'
          },
          indexes: ['status', 'createdAt']
        }
      }
    }
  }
} as const

export const INVENTED_PLANNER_STEPS = {
  storage: {
    collections: {
      steps: {
        columns: {
          title: 'text',
          prompt: 'text',
          status: 'text',
          order: 'integer'
        },
        indexes: ['status']
      }
    }
  }
} as const
