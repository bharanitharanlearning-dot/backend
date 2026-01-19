
import fs from 'fs';
const path = 'd:\\HRMS\\hrms-backend\\utils\\emailService.js';
try {
    const content = fs.readFileSync(path, 'utf8');

    const hasActiveExport = content.match(/^export const sendBulkAnnouncement/m);
    console.log("Active sendBulkAnnouncement:", hasActiveExport ? "YES" : "NO");

    const hasBrevoImport = content.match(/^import Brevo/m);
    console.log("Active Brevo Import:", hasBrevoImport ? "YES" : "NO");

} catch (e) { console.error(e); }
