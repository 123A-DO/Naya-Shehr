Naya Shehr

AI-Powered Civic Reporting & Gamified Community Engagement

Naya Shehr is a mobile-first web application that uses AI to identify civic problems, generate complaints, and encourage citizens to improve their communities.
Live Demo: https://naya-shehr.onrender.com/

💡 Key Features

1. AI-Powered Reporting
- Capture or upload civic problem photographs.
- Gemini automatically identifies the issue and severity.
- Generate descriptions and complaints in English and Urdu.
- Automatically attach GPS location.
- Reject irrelevant photographs.
- Create reports automatically after citizen review.

2. Interactive City Map
- Display reported problems as map pins.
- Color-coded case statuses.
- Filter by category and status.
- View issue details and report counts.

3. Case Tracking
- Track reports from submission to resolution.
- Follow existing cases.
- Confirm unresolved issues.
- Upload after-photos to verify resolutions.
- Copy or email complaints to authorities.

4. Gamification 
Inspired by GTA-style open-world games:
- Interactive city exploration.
- Discover nearby civic missions.
- Earn points for verified contributions.
- Unlock levels and badges.
- Compete on leaderboards.
- Track personal achievements.

5. Community Cleanup Drives
- Organize and join cleanup drives.
- Set date, time, and meeting location.
- View volunteers.
- Upload completion photographs.
- Verify results using Gemini.

6. User Profiles
- Points and levels.
- Badges and achievements.
- My Cases.
- Followed cases.
- Volunteer history.

7. Admin Dashboard
- View all reported cases.
- Manage case statuses.
- Review AI classifications.
- Monitor community activities.

AI Integration

Google Gemini API handles:

- Civic issue detection.
- Category and severity classification.
- Complaint generation in English and Urdu.
- Before-and-after photo comparison.
- Irrelevant image rejection.

Hazardous issues, including exposed wires, sewage, damaged roads, medical waste, and broken glass, are always routed to authorities.

Technology Stack

| Component | Technology |
|---|---|
| Frontend | React.js, Tailwind CSS |
| Backend | Node.js, Express |
| Database | MongoDB |
| AI | Google Gemini API |
| Maps | Leaflet, OpenStreetMap |
| Location | Browser GPS API |
| Image Storage | Cloudinary |

Safety & Anti-Abuse
- Duplicate detection within 50 meters.
- Daily reporting limits.
- No points for irrelevant images.
- Resolution rewards require verification.
- Hazardous cases cannot become volunteer missions.
- Low-confidence AI results require manual review.

Demo Data

Seeded demonstration cases around Wah Cantt and Rawalpindi.

All demo records are marked as `is_seeded: true`.

Setup

```bash
git clone <YOUR_REPOSITORY_URL>

cd naya-shehr

cd backend
npm install
npm run seed
npm run dev
```

In another terminal:

```bash
cd frontend
npm install
npm run dev
```

Configure your MongoDB URI, Gemini API key, and image storage credentials in the backend `.env` file.

Vision

Transform ordinary citizens into active contributors through AI-powered reporting, community action, and game-inspired civic engagement.

Report. Explore. Contribute. Transform your city.
