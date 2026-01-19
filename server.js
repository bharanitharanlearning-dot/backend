// Force restart - Final Logic Merge
import express from 'express';
import dotenv from 'dotenv';
import runMigration from './database/migrate.js';
import startLeaveBalanceCronJob from './jobs/leaveBalanceCron.js';
import teamRoutes from './routes/teamRoutes.js';
import mysql from 'mysql2';

// Import routes
import authRoutes from './routes/auth.js';
import employeeRoutes from './routes/employees.js';
import roleRoutes from './routes/roles.js';
import permissionRoutes from './routes/permissions.js';
import leaveTypeRoutes from './routes/leaveTypes.js';
import leaveRoutes from './routes/leaves.js';
import holidayRoutes from './routes/holidays.js';
import calendarRoutes from './routes/calendar.js';
import attendanceRoutes from './routes/attendance.js'
import syncRoutes from './routes/sync.js';
import announcementRoutes from './routes/announcements.js'
import { getAllDepartments } from './controllers/departmentController.js';
import logsRoutes from './routes/logs.js';
import { initializeScheduledJobs } from './jobs/emailloginJobs.js';

// ✅ ADD THIS IMPORT
import { scheduleAttendanceSync } from './jobs/attendancecronJobs.js';

dotenv.config();

const app = express();

// ============================================================
// 1. Manual CORS Configuration - MUST BE FIRST
// ============================================================
app.use((req, res, next) => {
    const allowedOrigins = [
        'https://sagous.netlify.app',
        'http://localhost:3000',
        'http://localhost:5173',
        'http://localhost:5174'
    ];

    const origin = req.headers.origin;
    if (allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
    }

    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    // Handle preflight
    if (req.method === 'OPTIONS') {
        return res.sendStatus(204);
    }

    next();
});

// ============================================================
// 2. Body Parsing Middleware - BEFORE ROUTES
// ============================================================
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ============================================================
// 3. Logging Middleware
// ============================================================
app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
    next();
});

// ============================================================
// 5. Routes - ALL ROUTES AFTER MIDDLEWARE
// ============================================================

// Health check
app.get('/api/health', (req, res) => {
    res.json({ success: true, message: 'Server is running', timestamp: new Date() });
});

// Temporary route to fetch all attendance logs from BIO database
app.get('/api/bio/attendance-logs', async (req, res) => {
    try {
        const connection = mysql.createConnection({
            host: process.env.BIO_DB_HOST,
            port: process.env.BIO_DB_PORT,
            user: process.env.BIO_DB_USERNAME,
            password: process.env.BIO_DB_PASSWORD,
            database: process.env.BIO_DB_DATABASE
        });

        connection.connect((err) => {
            if (err) {
                return res.status(500).json({
                    error: 'Database connection failed',
                    details: err.message
                });
            }

            connection.query('SELECT * FROM attendance_logs', (error, results) => {
                if (error) {
                    connection.end();
                    return res.status(500).json({
                        error: 'Query failed',
                        details: error.message
                    });
                }

                connection.end();
                res.json({
                    success: true,
                    count: results.length,
                    data: results
                });
            });
        });
    } catch (error) {
        res.status(500).json({
            error: 'Server error',
            details: error.message
        });
    }
});

// Temporary route to list all tables in BIO database
app.get('/api/bio/tables', async (req, res) => {
    try {
        const connection = mysql.createConnection({
            host: process.env.BIO_DB_HOST,
            port: process.env.BIO_DB_PORT,
            user: process.env.BIO_DB_USERNAME,
            password: process.env.BIO_DB_PASSWORD,
            database: process.env.BIO_DB_DATABASE
        });

        connection.connect((err) => {
            if (err) {
                return res.status(500).json({
                    error: 'Database connection failed',
                    details: err.message
                });
            }

            connection.query('SHOW TABLES', (error, results) => {
                if (error) {
                    connection.end();
                    return res.status(500).json({
                        error: 'Query failed',
                        details: error.message
                    });
                }

                const tables = results.map(row => Object.values(row)[0]);

                connection.end();
                res.json({
                    success: true,
                    database: process.env.BIO_DB_DATABASE,
                    tables: tables,
                    count: tables.length
                });
            });
        });
    } catch (error) {
        res.status(500).json({
            error: 'Server error',
            details: error.message
        });
    }
});

// Temporary endpoint to create superadmin - REMOVE AFTER FIRST USE
app.post('/api/setup/create-superadmin', async (req, res) => {
    try {
        const bcrypt = (await import('bcryptjs')).default;
        const pool = (await import('./config/db.js')).default;

        const { employee_id, name, email, password } = req.body;

        // Check if superadmin already exists
        const [existing] = await pool.query(
            'SELECT u.id FROM users u JOIN employees e ON u.id = e.user_id WHERE e.role_id = 1'
        );

        if (existing.length > 0) {
            return res.status(400).json({
                success: false,
                message: 'Superadmin already exists'
            });
        }

        // Hash password
        const hashedPassword = await bcrypt.hash(password, 10);

        // Insert user
        const [userResult] = await pool.query(
            'INSERT INTO users (employee_id, name, email, password) VALUES (?, ?, ?, ?)',
            [employee_id, name, email, hashedPassword]
        );

        // Insert employee with superadmin role (role_id = 1)
        await pool.query(
            'INSERT INTO employees (user_id, mobile_number, role_id, date_of_joining, designation, is_active) VALUES (?, ?, ?, ?, ?, ?)',
            [userResult.insertId, '9999999999', 1, new Date(), 'System Administrator', true]
        );

        res.json({
            success: true,
            message: 'Superadmin created successfully',
            credentials: { email, password }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Main application routes
import path from 'path';
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

import profileRoutes from './routes/profile.js';

// ... (existing imports)

// Serve Uploads Static Folder
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.use('/api/sync', syncRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/permissions', permissionRoutes);
app.use('/api/leave-types', leaveTypeRoutes);
app.use('/api/leaves', leaveRoutes);
app.use('/api/holidays', holidayRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/teams', teamRoutes);
app.use('/api/departments', getAllDepartments);
app.use('/api/profile', profileRoutes); // NEW
app.use('/api', logsRoutes);

// ============================================================
// 6. Error Handling - AFTER ALL ROUTES
// ============================================================

// Error handling middleware
app.use((err, req, res, next) => {
    console.error('Error:', err.stack);
    res.status(500).json({
        success: false,
        message: 'Something went wrong!',
        error: process.env.NODE_ENV === 'development' ? err.message : {}
    });
});

app.get('/status', (req, res) => {
    res.status(200).json({ status: 'alive', time: new Date() });
});

// 404 handler - MUST BE LAST
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: 'Route not found'
    });
});

// ============================================================
// 7. Start Server
// ============================================================

const PORT = process.env.PORT || 5000;

// Start server with automatic migration
const startServer = async () => {
    try {
        // Run database migration
        console.log('🔄 Checking database...');
        await runMigration();

        // Start Express server
        app.listen(PORT, () => {
            console.log('='.repeat(50));
            console.log(`✅ Server running on port ${PORT}`);
            console.log(`🌐 API URL: http://localhost:${PORT}/api`);
            console.log(`🗄️  Database: ${process.env.DB_NAME}`);
            console.log('='.repeat(50));

            // ✅ Initialize cron jobs AFTER server starts
            console.log('\n' + '='.repeat(50));
            console.log('🤖 INITIALIZING CRON JOBS...');
            console.log('='.repeat(50));

            try {
                console.log('\n1️⃣ Starting Leave Balance Cron...');
                startLeaveBalanceCronJob();
                console.log('✅ Leave balance cron initialized\n');

                console.log('2️⃣ Starting Attendance Sync Cron...');
                scheduleAttendanceSync();
                console.log('✅ Attendance sync cron initialized\n');

                console.log('3️⃣ Starting Email Login Jobs...');
                initializeScheduledJobs();
                console.log('✅ Email login jobs initialized\n');

                console.log('='.repeat(50));
                console.log('✅ ALL CRON JOBS STARTED SUCCESSFULLY');
                console.log('='.repeat(50) + '\n');
            } catch (cronError) {
                console.error('❌ Cron initialization error:', cronError);
                console.error('Stack:', cronError.stack);
            }
        });
    } catch (error) {
        console.error('❌ Failed to start server:', error);
        process.exit(1);
    }
};

startServer();