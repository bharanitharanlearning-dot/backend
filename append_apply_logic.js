import fs from 'fs';
import path from 'path';

const controllerPath = path.resolve('d:/HRMS/hrms-backend/controllers/leaveController.js');

const newCode = `

// ============================================
// RESTORED APPLY LEAVE FUNCTION
// ============================================
export const applyLeave = async (req, res) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const { leave_type_id, from_date, to_date, reason, is_half_day } = req.body;
        const employee_id = req.user.emp_id;

        // Calculate days
        const start = moment(from_date);
        const end = moment(to_date);
        let number_of_days = end.diff(start, 'days') + 1;
        
        if (is_half_day) {
            number_of_days = 0.5;
        }

        // Check overlapping
        const [overlapping] = await connection.query(
            \`SELECT * FROM leave_applications
             WHERE employee_id = ? AND status != 'rejected' AND status != 'cancelled'
             AND ((from_date BETWEEN ? AND ?) OR (to_date BETWEEN ? AND ?))\`,
            [employee_id, from_date, to_date, from_date, to_date]
        );

        if (overlapping.length > 0) {
            await connection.rollback();
            return res.status(400).json({
                success: false,
                message: 'Leave already applied for this period'
            });
        }

        // Validation for LOP/OD vs Regular Leaves
        const [leaveType] = await connection.query('SELECT * FROM leave_types WHERE id = ?', [leave_type_id]);
        if (leaveType.length === 0) {
             await connection.rollback();
             return res.status(400).json({ success: false, message: 'Invalid leave type' });
        }
        
        const typeCode = leaveType[0].leave_code;
        const isExemptFromBalance = ['LOP', 'OD', 'CO'].includes(typeCode);

        // Check Balance (if not exempt)
        if (!isExemptFromBalance) {
            const currentYear = moment(from_date).year();
            
            // Get total balance available for the year
            const [balances] = await connection.query(
                \`SELECT * FROM leave_balances 
                 WHERE employee_id = ? AND leave_type_id = ? AND year = ?
                 AND balance > 0
                 ORDER BY month ASC\`,
                [employee_id, leave_type_id, currentYear]
            );

            const totalAvailable = balances.reduce((sum, b) => sum + parseFloat(b.balance), 0);

            if (totalAvailable < number_of_days) {
                await connection.rollback();
                return res.status(400).json({
                    success: false,
                    message: \`Insufficient leave balance. Available: \${totalAvailable}, Requested: \${number_of_days}\`
                });
            }
        }

        // Insert Application
        const [result] = await connection.query(
            \`INSERT INTO leave_applications 
             (employee_id, leave_type_id, from_date, to_date, number_of_days, is_half_day, reason, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')\`,
            [employee_id, leave_type_id, from_date, to_date, number_of_days, is_half_day ? 1 : 0, reason]
        );

        await connection.commit();

        res.status(201).json({
            success: true,
            message: 'Leave application submitted successfully',
            data: { id: result.insertId }
        });

    } catch (error) {
        await connection.rollback();
        console.error('Apply Leave Error:', error);
        res.status(500).json({
            success: false,
            message: 'Error applying leave',
            error: error.message
        });
    } finally {
        connection.release();
    }
};
`;

try {
    fs.appendFileSync(controllerPath, newCode);
    console.log('✅ Successfully appended applyLeave to leaveController.js');
} catch (error) {
    console.error('❌ Error appending file:', error);
}
