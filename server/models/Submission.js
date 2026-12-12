/**
 * Submission Model
 * Tracks user code submissions for problems
 */

import mongoose from 'mongoose';

const submissionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required() { return this.jobKind !== 'run'; },
    index: true,
  },
  problemId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Problem',
    required() { return this.jobKind !== 'run'; },
  },
  problemName: {
    type: String,
    required() { return this.jobKind !== 'run'; },
  },
  code: {
    type: String,
    required: true,
  },
  language: {
    type: String,
    required: true,
    enum: ['cpp', 'java', 'python', 'javascript'],
  },
  verdict: {
    type: String,
    enum: ['Accepted', 'Wrong Answer', 'Time Limit Exceeded', 'Runtime Error', 'Compilation Error', 'Infrastructure Failure'],
  },
  status: {
    type: String,
    enum: ['success', 'failed', 'error'],
  },
  jobKind: { type: String, enum: ['judge', 'run'] },
  jobState: { type: String, enum: ['queued', 'running', 'finished', 'dead'] },
  idempotencyKey: String,
  runToken: String,
  input: String,
  testCases: [{ _id: false, input: String, output: String, isPublic: Boolean }],
  result: mongoose.Schema.Types.Mixed,
  attempts: { type: Number, default: 0 },
  recoveredLease: Boolean,
  availableAt: Date,
  expiresAt: Date,
  jobDeadline: Date,
  leaseToken: String,
  leaseUntil: Date,
  submittedAt: {
    type: Date,
    default: Date.now,
    index: true,
  },
}, {
  timestamps: true,
  writeConcern: { w: 'majority', j: true },
});

// Index for efficient queries
submissionSchema.index({ userId: 1, submittedAt: -1 });
submissionSchema.index({ userId: 1, idempotencyKey: 1 }, {
  unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } },
});
submissionSchema.index({ jobState: 1, availableAt: 1, submittedAt: 1 });
submissionSchema.index({ jobState: 1, leaseUntil: 1 });
submissionSchema.index({ jobState: 1, jobDeadline: 1 });
submissionSchema.index({ runToken: 1 }, { sparse: true, unique: true });
submissionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const Submission = mongoose.model('Submission', submissionSchema);
export default Submission;
