
import express from 'express';
import { protect } from '../middleware/auth.js';
import upload from '../config/upload.js'; // The multer config
import { uploadProfileImage, getProfile } from '../controllers/profileController.js';

const router = express.Router();

// Get Profile
router.get('/', protect, getProfile);

// Upload Image
router.post('/upload-image', protect, upload.single('profileImage'), uploadProfileImage);

export default router;
