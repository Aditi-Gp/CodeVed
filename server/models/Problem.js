// server/models/Problem.js
import mongoose from 'mongoose';

const testCaseSchema = new mongoose.Schema({
  input: { type: String, default: "" },
  output: { type: String, default: "" },
  isPublic: { type: Boolean, default: false }
});

const problemSchema = new mongoose.Schema({
  name: String,
  statement: String,
  difficulty: String,
  topics: [String],
  testCases: {
    type: [testCaseSchema],
    validate: {
      validator: cases => cases.length > 0 && cases.every(test =>
        typeof test?.input === 'string' && typeof test.output === 'string'
      ),
      message: 'A problem must have at least one valid test case',
    },
  },
});

const Problem = mongoose.model('Problem', problemSchema);
export default Problem;
