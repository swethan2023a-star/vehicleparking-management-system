# Vehicle Parking Project Deployment

## What Is Deployed
- Backend API: `rfidbackend/server.js`
- Frontend pages: served by Express from `vehfrontend - Copy`
- Database: MongoDB via `MONGO_URI`

## Local Production-Style Run
1. Create env file:
   - Copy `rfidbackend/.env.example` to `rfidbackend/.env`
   - Fill in `MONGO_URI` (and Twilio values if needed)
2. Install backend deps:
   - `npm install --prefix rfidbackend`
3. Start app:
   - `npm start --prefix rfidbackend`
4. Open:
   - `http://localhost:5000`

## Render Deploy (using `render.yaml`)
1. Push this repo to GitHub.
2. In Render, create a new Blueprint and select this repo.
3. Set required secrets in Render:
   - `MONGO_URI` (required)
   - `TWILIO_SID` (optional)
   - `TWILIO_AUTH_TOKEN` (optional)
   - `TWILIO_PHONE` (optional)
4. Deploy. Render will run:
   - Build: `npm install --prefix rfidbackend`
   - Start: `npm start --prefix rfidbackend`
5. Open the Render service URL.

## Notes
- Frontend API calls now use same-origin `/api/...`, so no frontend URL changes are needed per environment.
- Twilio is optional; if not configured, OTP is logged in server output.
- `r-dashboard` is a separate R Shiny app and is not part of this Node deployment.
