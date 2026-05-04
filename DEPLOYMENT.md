# Deployment Guide: DHconnect

DHconnect is a full-stack application using Vite (Frontend) and Express + WebSockets (Signaling Server).

## Option 1: Vercel (Frontend Only)
You can deploy the React frontend to Vercel easily, but you will need to host the signaling server elsewhere.

1. Push your code to GitHub.
2. Connect the repository to Vercel.
3. Vercel will automatically detect the Vite project and use `npm run build`.
4. **Important:** Update `src/lib/signaling.ts` to point to your live signaling server URL instead of `window.location.host`.

## Option 2: Railway / Render (Full-stack)
These platforms support persistent Node.js processes required for WebSockets.

1. Create a new project.
2. Select "GitHub Repository".
3. Set the start command to `npm start`.
4. Set the environment variable `NODE_ENV=production`.
5. The signaling server and the frontend will run together on the same port.

## Local Production Test
1. `npm run build`
2. `NODE_ENV=production npm start`
3. Open `http://localhost:3000`
