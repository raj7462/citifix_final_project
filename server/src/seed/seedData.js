import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import User from '../models/User.js';
import Complaint from '../models/Complaint.js';
import Broadcast from '../models/Broadcast.js';
import Notification from '../models/Notification.js';

// Local development sample data only. It ERASES users, complaints and broadcasts.
const seed = async () => {
  const uri = process.env.MONGO_URI || '';
  const password = process.env.SEED_PASSWORD || '';
  if (process.env.NODE_ENV === 'production') throw new Error('Seeding is disabled in production.');
  if (!process.argv.includes('--wipe')) throw new Error('Seeding erases data. Re-run with: npm run seed -- --wipe');
  if (!/^mongodb:\/\/(127\.0\.0\.1|localhost|mongo)[:/]/.test(uri) && !process.argv.includes('--remote')) {
    throw new Error('MONGO_URI is not a local database. Add --remote only for a disposable test database.');
  }
  if (password.length < 8) throw new Error('Set SEED_PASSWORD (at least 8 characters) for the sample accounts.');
  await connectDB();

  await Promise.all([
    User.deleteMany({}),
    Complaint.deleteMany({}),
    Broadcast.deleteMany({}),
    Notification.deleteMany({}),
  ]);

  const [citizenAarav, citizenMeera, authPwd, authJal, ngoGreen, brandClean] = await User.create([
    {
      username: 'aarav_rohini',
      email: 'aarav@cityfix.in',
      phone: '9876543210',
      password,
      role: 'citizen',
      primaryLocality: 'Rohini',
    },
    {
      username: 'meera_dwarka',
      email: 'meera@cityfix.in',
      phone: '9876543211',
      password,
      role: 'citizen',
      primaryLocality: 'Dwarka',
    },
    {
      username: 'pwd_officer_north',
      email: 'pwd.rohini@cityfix.gov.in',
      phone: '9811122233',
      password,
      role: 'authority',
      approvalStatus: 'approved',
      primaryLocality: 'Rohini',
      authorityDepartment: 'Public Works Department (PWD)',
      badgeId: 'PWD-DL-4092',
    },
    {
      username: 'djb_engineer',
      email: 'djb@cityfix.gov.in',
      phone: '9811122244',
      password,
      role: 'authority',
      approvalStatus: 'approved',
      primaryLocality: 'Rohini',
      authorityDepartment: 'Delhi Jal Board',
      badgeId: 'DJB-NW-118',
    },
    {
      username: 'green_earth_ngo',
      email: 'greenearth@cityfix.org',
      phone: '9822233344',
      password,
      role: 'volunteer',
      primaryLocality: 'Rohini',
      volunteerType: 'NGO',
      organizationName: 'Green Earth Civic Foundation',
      approvalStatus: 'approved',
    },
    {
      username: 'urban_care_brand',
      email: 'csr@urbancare.in',
      phone: '9833344455',
      password,
      role: 'volunteer',
      primaryLocality: 'Saket',
      volunteerType: 'Brand',
      organizationName: 'UrbanCare Infrastructure CSR',
      approvalStatus: 'approved',
    },
  ]);

  const now = Date.now();

  await Complaint.create([
    {
      title: 'Deep pothole on the main road near Sector 7 market',
      description:
        'A wide, water-filled pothole on the main arterial road slows down morning traffic and poses a hazard to two-wheelers at night.',
      category: 'Damaged roads and potholes',
      tags: ['Pothole', 'Main Road', 'Safety'],
      locality: 'Rohini',
      landmark: 'Opposite Sector 7 Bus Stand',
      coordinates: { lat: 28.7041, lng: 77.1025 },
      routedDepartment: 'Public Works Department (PWD)',
      status: 'fix_submitted',
      priority: 'normal',
      isEscalated: false,
      escalationDeadline: new Date(now + 28 * 3600 * 1000),
      createdBy: citizenAarav._id,
      supporters: [citizenAarav._id, citizenMeera._id],
      authorityResponse: {
        decision: 'accepted',
        message: 'Accepted by Public Works Department (PWD). Hot-mix repair crew dispatched.',
        department: 'Public Works Department (PWD)',
        respondedByName: 'pwd_officer_north',
        respondedAt: new Date(now - 6 * 3600 * 1000),
      },
      resolvedByType: 'authority',
      resolvedByName: 'Public Works Department (PWD)',
      thread: [
        {
          author: citizenAarav._id,
          authorName: 'aarav_rohini',
          authorRole: 'citizen',
          message: 'Reported pothole with GPS stamp. Auto-routed to PWD.',
          createdAt: new Date(now - 14 * 3600 * 1000),
        },
        {
          author: citizenMeera._id,
          authorName: 'meera_dwarka',
          authorRole: 'citizen',
          message: 'Same issue observed yesterday evening; added details to support this thread.',
          createdAt: new Date(now - 10 * 3600 * 1000),
        },
        {
          author: authPwd._id,
          authorName: 'pwd_officer_north (Public Works Department (PWD))',
          authorRole: 'authority',
          message: 'Authority ACCEPTED: Work assigned to North Zone maintenance unit.',
          createdAt: new Date(now - 6 * 3600 * 1000),
        },
        {
          author: authPwd._id,
          authorName: 'Public Works Department (PWD)',
          authorRole: 'authority',
          message: 'Fix submitted for citizen review: Pothole levelled and resurfaced. Please inspect and verify.',
          createdAt: new Date(now - 1 * 3600 * 1000),
        },
      ],
    },
    {
      title: 'Overflowing sewer line and stagnant water near Block C park',
      description:
        'Sewage water has been overflowing onto the residential lane for over 3 days without clearance.',
      category: 'Overflowing sewers and blocked drains',
      tags: ['Sewer', 'Sanitation', 'Urgent'],
      locality: 'Rohini',
      landmark: 'Sector 9 Block C Gate 2',
      coordinates: { lat: 28.7134, lng: 77.1182 },
      routedDepartment: 'Delhi Jal Board',
      status: 'accepted',
      priority: 'high',
      isEscalated: true,
      escalationDeadline: new Date(now - 4 * 3600 * 1000),
      escalatedAt: new Date(now - 4 * 3600 * 1000),
      createdBy: citizenAarav._id,
      supporters: [citizenAarav._id],
      authorityResponse: {
        decision: 'accepted',
        message: 'Jetting machine requisitioned for desilting.',
        department: 'Delhi Jal Board',
        respondedByName: 'djb_engineer',
        respondedAt: new Date(now - 26 * 3600 * 1000),
      },
      thread: [
        {
          author: citizenAarav._id,
          authorName: 'aarav_rohini',
          authorRole: 'citizen',
          message: 'Filed complaint with GPS coordinates.',
          createdAt: new Date(now - 30 * 3600 * 1000),
        },
        {
          authorName: 'Accountability Timer',
          authorRole: 'system',
          message:
            'Escalation timer expired without verified resolution. Promoted to High Priority and opened to Volunteers, NGOs, and Brands.',
          createdAt: new Date(now - 4 * 3600 * 1000),
        },
      ],
    },
    {
      title: 'Garbage dumping pile outside community school wall',
      description:
        'Uncollected municipal waste accumulating along the footpath, attracting stray cattle and blocking pedestrians.',
      category: 'Garbage dumping and poor sanitation',
      tags: ['Garbage', 'MCD', 'Footpath'],
      locality: 'Dwarka',
      landmark: 'Sector 12 Metro Feeder Road',
      coordinates: { lat: 28.5921, lng: 77.0460 },
      routedDepartment: 'Municipal Corporation of Delhi (MCD)',
      status: 'reported',
      priority: 'high',
      isEscalated: true,
      escalationDeadline: new Date(now - 2 * 3600 * 1000),
      escalatedAt: new Date(now - 2 * 3600 * 1000),
      createdBy: citizenMeera._id,
      supporters: [citizenMeera._id],
      thread: [
        {
          author: citizenMeera._id,
          authorName: 'meera_dwarka',
          authorRole: 'citizen',
          message: 'Reported garbage accumulation near Sector 12.',
          createdAt: new Date(now - 26 * 3600 * 1000),
        },
        {
          authorName: 'Accountability Timer',
          authorRole: 'system',
          message:
            'Escalated to High Priority! Open to verified Volunteers, NGOs, and Brands for cleanup support.',
          createdAt: new Date(now - 2 * 3600 * 1000),
        },
      ],
    },
    {
      title: 'Uncovered storm-water manhole near school crossing',
      description: 'Concrete cover broken and missing, creating a dangerous drop for schoolchildren.',
      category: 'Broken or uncovered manholes',
      tags: ['Manhole', 'Child Safety'],
      locality: 'Saket',
      landmark: 'J-Block Market Lane',
      coordinates: { lat: 28.5245, lng: 77.2066 },
      routedDepartment: 'New Delhi Municipal Council (NDMC)',
      status: 'verified',
      priority: 'normal',
      isEscalated: false,
      escalationDeadline: new Date(now - 10 * 3600 * 1000),
      createdBy: citizenMeera._id,
      supporters: [citizenMeera._id, citizenAarav._id],
      resolvedByType: 'volunteer',
      resolvedByName: 'Green Earth Civic Foundation (NGO)',
      verifiedAt: new Date(now - 5 * 3600 * 1000),
      thread: [
        {
          author: citizenMeera._id,
          authorName: 'meera_dwarka',
          authorRole: 'citizen',
          message: 'Reported uncovered manhole.',
          createdAt: new Date(now - 22 * 3600 * 1000),
        },
        {
          author: ngoGreen._id,
          authorName: 'Green Earth Civic Foundation (NGO)',
          authorRole: 'volunteer',
          message: 'Installed heavy-duty RCC cover and barricaded until cured.',
          createdAt: new Date(now - 7 * 3600 * 1000),
        },
        {
          author: citizenMeera._id,
          authorName: 'meera_dwarka',
          authorRole: 'citizen',
          message: 'Citizen VERIFIED the after photo. Complaint officially closed.',
          createdAt: new Date(now - 5 * 3600 * 1000),
        },
      ],
    },
  ]);

  await Broadcast.create([
    {
      locality: 'Rohini',
      type: 'Outage',
      department: 'Delhi Jal Board',
      title: 'Scheduled pipeline valve maintenance',
      message: 'Water supply paused from 10 AM to 2 PM in Sectors 7, 8, and 9.',
      postedBy: authJal._id,
    },
    {
      locality: 'Rohini',
      type: 'Alert',
      department: 'Municipal Corporation of Delhi (MCD)',
      title: 'Monsoon waterlogging advisory',
      message: 'Waterlogging expected near the main road underpass. Please use alternate service lane.',
      postedBy: authPwd._id,
    },
    {
      locality: 'Rohini',
      type: 'Update',
      department: 'Public Works Department (PWD)',
      title: 'Arterial road resurfacing drive',
      message: 'Pothole repair on the main road starts tomorrow morning at 7:00 AM.',
      postedBy: authPwd._id,
    },
    {
      locality: 'Dwarka',
      type: 'Update',
      department: 'Municipal Corporation of Delhi (MCD)',
      title: 'Night-shift sanitation sweep',
      message: 'Additional compactor trucks deployed across Dwarka Sectors 6 to 12.',
      postedBy: authPwd._id,
    },
  ]);

  console.log('[Seed] Database seeded successfully with demo users, complaints, and broadcasts.');
  await mongoose.disconnect();
};

seed().catch((err) => {
  console.error('[Seed] Error:', err);
  process.exit(1);
});
