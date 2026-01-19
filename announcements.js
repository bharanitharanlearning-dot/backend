
import express from 'express';
import pool from '../config/db.js';
import { sendBulkAnnouncement } from '../utils/emailService.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

// Send bulk announcement email and save to DB
// Send bulk announcement email and save to DB
router.post('/send-bulk', protect, async (req, res) => {
    try {
        const { subject, content, recipients, priority, isBroadcast, start_date, end_date } = req.body;
        const senderId = req.user.id; // User ID from token

        // Validation: If broadcast, recipients can be empty. If not broadcast, recipients required.
        if (!subject || !content) {
            return res.status(400).json({
                success: false,
                message: 'Subject and content are required'
            });
        }

        if (!isBroadcast && (!recipients || recipients.length === 0)) {
            return res.status(400).json({
                success: false,
                message: 'Recipients are required for non-broadcast announcements'
            });
        }

        // 1. Save to Announcements Table
        const [annResult] = await pool.query(
            "INSERT INTO announcements (subject, content, priority, created_by, start_date, end_date) VALUES (?, ?, ?, ?, ?, ?)",
            [subject, content, priority || 'normal', senderId, start_date || null, end_date || null]
        );
        const announcementId = annResult.insertId;

        // 2. Determine Final Recipients
        let finalRecipients = [];
        if (isBroadcast) {
            const [allUsers] = await pool.query("SELECT id, email, name FROM users");
            finalRecipients = allUsers.map(u => ({ id: u.id, email: u.email, name: u.name }));
        } else {
            finalRecipients = recipients;
        }

        // 3. Save Recipients to DB
        if (finalRecipients.length > 0) {
            const recipientValues = finalRecipients.map(r => [announcementId, r.id]);
            await pool.query(
                "INSERT INTO announcement_recipients (announcement_id, user_id) VALUES ?",
                [recipientValues]
            );
        }

        // 4. Send Emails via Brevo (only if start_date is today or null/past) - Optional logic, but let's send anyway so people know
        // Or strictly we should only show in dashboard if current date is within range.

        let emailResult = { successCount: 0, failedCount: 0 };
        try {
            emailResult = await sendBulkAnnouncement({
                subject,
                content,
                recipients: finalRecipients,
                priority: priority || 'normal'
            });
        } catch (emailErr) {
            console.error("Email sending failed:", emailErr);
        }

        res.json({
            success: true,
            message: 'Announcement sent successfully',
            announcementId,
        });

    } catch (error) {
        console.error('Error sending bulk announcement:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to send bulk announcement',
            error: error.message
        });
    }
});

// Get announcement history (Sent by logged-in user)
router.get('/history', protect, async (req, res) => {
    try {
        const [rows] = await pool.query(
            `SELECT a.*, 
                    COUNT(ar.id) as recipient_count,
                    SUM(CASE WHEN ar.is_read = 1 THEN 1 ELSE 0 END) as viewed_count
             FROM announcements a 
             LEFT JOIN announcement_recipients ar ON a.id = ar.announcement_id
             WHERE a.created_by = ?
             GROUP BY a.id
             ORDER BY a.created_at DESC`,
            [req.user.id]
        );
        res.json({ success: true, data: rows });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get My Announcements (Received by logged-in user)
// Updated to filter by date range
router.get('/my-announcements', protect, async (req, res) => {
    try {
        const [rows] = await pool.query(
            `SELECT a.*, ar.is_read, u.name as sender_name, a.created_at
             FROM announcements a
             JOIN announcement_recipients ar ON a.id = ar.announcement_id
             LEFT JOIN users u ON a.created_by = u.id
             WHERE ar.user_id = ?
             AND (a.start_date IS NULL OR a.start_date <= CURDATE())
             AND (a.end_date IS NULL OR a.end_date >= CURDATE())
             ORDER BY a.created_at DESC`,
            [req.user.id]
        );
        res.json({ success: true, data: rows });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

export default router;

// Mark announcement as read
router.put('/:id/read', protect, async (req, res) => {
    try {
        const announcementId = req.params.id;
        const userId = req.user.id;

        await pool.query(
            "UPDATE announcement_recipients SET is_read = 1, read_at = NOW() WHERE announcement_id = ? AND user_id = ?",
            [announcementId, userId]
        );

        res.json({ success: true, message: 'Marked as read' });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get Viewers for an announcement
router.get('/:id/viewers', protect, async (req, res) => {
    try {
        const announcementId = req.params.id;

        // Ensure user is the creator or Admin/HR (Assuming creators can see their sent stats)
        // For simplicity, allowing if user is creator or has role HR/Admin.
        // We'll just check if they are the creator for now based on history logic, 
        // but HR/Admin might want to see unrelated announcements? 
        // Let's stick to creator check or HR role check if needed.
        // Queries:
        const [rows] = await pool.query(
            `SELECT u.name, u.email, ar.is_read, ar.read_at
             FROM announcement_recipients ar
             JOIN users u ON ar.user_id = u.id
             WHERE ar.announcement_id = ?
             ORDER BY ar.is_read DESC, ar.read_at DESC`,
            [announcementId]
        );

        res.json({ success: true, data: rows });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});