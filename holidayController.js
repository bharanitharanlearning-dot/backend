import pool from '../config/db.js';

export const getAllHolidays = async (req, res) => {
    try {
        const { year } = req.query;
        const currentYear = year || new Date().getFullYear();

        const [holidays] = await pool.query(
            'SELECT id, name as holiday_name, date as holiday_date, description, is_mandatory, YEAR(date) as year FROM holidays WHERE YEAR(date) = ? ORDER BY date',
            [currentYear]
        );

        res.json({ success: true, data: holidays });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error fetching holidays',
            error: error.message
        });
    }
};

export const createHoliday = async (req, res) => {
    try {
        const { holiday_name, holiday_date, description, is_mandatory } = req.body;

        const [result] = await pool.query(
            `INSERT INTO holidays (name, date, description, is_mandatory)
             VALUES (?, ?, ?, ?)`,
            [holiday_name, holiday_date, description, is_mandatory || 0]
        );

        res.status(201).json({
            success: true,
            message: 'Holiday created successfully',
            data: { id: result.insertId }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error creating holiday',
            error: error.message
        });
    }
};

export const updateHoliday = async (req, res) => {
    try {
        const { id } = req.params;
        const { holiday_name, holiday_date, description, is_mandatory } = req.body;

        await pool.query(
            `UPDATE holidays 
             SET name = ?, date = ?, description = ?, is_mandatory = ?
             WHERE id = ?`,
            [holiday_name, holiday_date, description, is_mandatory, id]
        );

        res.json({
            success: true,
            message: 'Holiday updated successfully'
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error updating holiday',
            error: error.message
        });
    }
};

export const deleteHoliday = async (req, res) => {
    try {
        const { id } = req.params;
        await pool.query('DELETE FROM holidays WHERE id = ?', [id]);

        res.json({
            success: true,
            message: 'Holiday deleted successfully'
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Error deleting holiday',
            error: error.message
        });
    }
};