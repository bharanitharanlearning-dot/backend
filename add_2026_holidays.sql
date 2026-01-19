-- 2026 Holiday Calendar for HRMS
-- Based on the uploaded holiday list

-- First, check if holidays table exists
SELECT * FROM holidays LIMIT 5;

-- Insert 2026 Holidays
INSERT INTO holidays (name, date, is_mandatory, description, created_at, updated_at) VALUES
('New Year', '2026-01-01', 0, 'New Year celebration', NOW(), NOW()),
('Pongal', '2026-01-15', 0, 'Tamil harvest festival', NOW(), NOW()),
('Republic Day', '2026-01-26', 1, 'Republic Day - Mandatory Leave', NOW(), NOW()),
('Tamil New Year', '2026-04-14', 0, 'Tamil New Year celebration', NOW(), NOW()),
('May Day', '2026-05-01', 1, 'Labour Day - Mandatory Leave', NOW(), NOW()),
('Independence Day', '2026-08-15', 1, 'Independence Day - Mandatory Leave', NOW(), NOW()),
('Milad-un-Nabi', '2026-08-26', 0, 'Prophet Muhammad Birthday', NOW(), NOW()),
('Vinayakar Chaturthi', '2026-09-14', 0, 'Ganesh Chaturthi', NOW(), NOW()),
('Gandhi Jayanthi', '2026-10-02', 1, 'Gandhi Jayanthi - Mandatory Leave', NOW(), NOW()),
('Deepavali', '2026-11-08', 0, 'Festival of Lights', NOW(), NOW()),
('Christmas', '2026-12-25', 0, 'Christmas celebration', NOW(), NOW())
ON DUPLICATE KEY UPDATE 
    name = VALUES(name),
    is_mandatory = VALUES(is_mandatory),
    description = VALUES(description),
    updated_at = NOW();

-- Verify the holidays
SELECT * FROM holidays WHERE YEAR(date) = 2026 ORDER BY date;
