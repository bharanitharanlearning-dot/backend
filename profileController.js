
import pool from '../config/db.js';
import fs from 'fs';
import path from 'path';

// Upload Profile Image
export const uploadProfileImage = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, message: 'No file uploaded' });
        }

        const userId = req.user.id;
        const filePath = req.file.path.replace(/\\/g, '/'); // Normalize path for Windows

        // ...

        // 1. Get old image to delete (optional, avoids junk)
        const [users] = await pool.query('SELECT profile_image FROM users WHERE id = ?', [userId]);
        const oldImage = users[0]?.profile_image;

        // 2. Update DB
        await pool.query('UPDATE users SET profile_image = ? WHERE id = ?', [filePath, userId]);

        // 3. Delete old image if exists and not same (simple cleanup)
        if (oldImage && oldImage !== filePath && fs.existsSync(oldImage)) {
            try {
                fs.unlinkSync(oldImage);
            } catch (err) {
                console.error("Failed to delete old image:", err);
            }
        }

        res.json({
            success: true,
            message: 'Profile image updated successfully',
            data: {
                imageUrl: filePath
            }
        });

    } catch (error) {
        console.error('Upload Error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};

// Get Profile Info (Basic)
export const getProfile = async (req, res) => {
    try {
        const userId = req.user.id;
        const [users] = await pool.query(`
            SELECT u.id, u.name, u.email, u.profile_image, e.designation, r.role_name, d.department_name
            FROM users u
            LEFT JOIN employees e ON u.id = e.user_id
            LEFT JOIN roles r ON e.role_id = r.id
            LEFT JOIN departments d ON e.department_id = d.id
            WHERE u.id = ?
        `, [userId]);

        if (users.length === 0) return res.status(404).json({ success: false, message: 'User not found' });

        res.json({
            success: true,
            data: users[0]
        });

    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};
