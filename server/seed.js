// server/seed.js
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import Problem from './models/Problem.js';

dotenv.config();

const problems = [
  {
    name: "Sum of Two Numbers",
    statement: "Read two integers and print their sum.",
    difficulty: "Easy",
    testCases: [
      { input: "2 3", output: "5", isPublic: true },
      { input: "100 50", output: "150" }
    ]
  },
  {
    name: "Factorial",
    statement: "Print the factorial of a number N.",
    difficulty: "Easy",
    testCases: [
      { input: "5", output: "120", isPublic: true },
      { input: "1", output: "1" }
    ]
  },
  {
    name: "Palindrome Checker",
    statement: "Check if the given string is a palindrome.",
    difficulty: "Medium",
    testCases: [
      { input: "madam", output: "YES", isPublic: true },
      { input: "hello", output: "NO" }
    ]
  },
  {
    name: "GCD of Two Numbers",
    statement: "Compute the GCD of two numbers.",
    difficulty: "Medium",
    testCases: [
      { input: "12 18", output: "6", isPublic: true },
      { input: "100 25", output: "25" }
    ]
  },
  {
    name: "Count Digits",
    statement: "Count the number of digits in a given number.",
    difficulty: "Easy",
    testCases: [
      { input: "12345", output: "5", isPublic: true },
      { input: "0", output: "1" }
    ]
  }
];


try {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/algou');
  for (const problem of problems) {
    await Problem.updateOne({ name: problem.name }, { $setOnInsert: problem }, { upsert: true });
  }
  console.log('Sample problems are available');
} catch (error) {
  console.error('Could not seed sample problems:', error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
