import fs from 'fs';
import path from 'path';

const filePath = path.resolve('d:/HRMS/hrms-backend/controllers/leaveController.js');
const content = fs.readFileSync(filePath, 'utf8');
const lines = content.split('\n');

console.log('--- CHECKING ACTIVE EXPORTS ---');
lines.forEach((line, index) => {
    // Check if line starts with 'export const' (ignoring whitespace)
    // and excludes lines starting with comments //
    if (/^\s*export const getLeaveBalance/.test(line)) {
        console.log(`ACTIVE Line ${index + 1}: ${line.trim()}`);
    }
});
