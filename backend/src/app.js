import express from "express";
import cors from "cors";
import alumniRouter from "./routes/alumni.routes.js";
import authRouter from "./routes/auth.routes.js";
import chatRouter from "./routes/chat.routes.js";
import eventRouter from "./routes/event.routes.js";
import forumRouter from "./routes/forum.routes.js";
import mentorshipRequestRouter from "./routes/mentorship-request.routes.js";
import opportunityRouter from "./routes/opportunity.routes.js";
import referralRequestRouter from "./routes/referral-request.routes.js";
import reportRouter from "./routes/report.routes.js";
import successStoryRouter from "./routes/success-story.routes.js";
import userRouter from "./routes/user.routes.js";
import verificationRouter from "./routes/verification.routes.js";
import linkedinRouter from "./routes/linkedin.routes.js";
import { openApiDocument } from "./docs/openapi.js";

const app = express();

app.use(
  cors({
    origin: true,
    credentials: true,
  })
);

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));

// Normalize duplicate slashes in request URLs (e.g. //api/v1 -> /api/v1)
app.use((req, res, next) => {
  if (req.url && req.url.includes("//")) {
    req.url = req.url.replace(/\/{2,}/g, "/");
  }
  next();
});

// API Routes
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/users", userRouter);
app.use("/api/v1/verification", verificationRouter);
app.use("/api/v1/linkedin", linkedinRouter);
app.use("/api/v1/alumni", alumniRouter);
app.use("/api/v1/mentorship-requests", mentorshipRequestRouter);
app.use("/api/v1/referral-requests", referralRequestRouter);
app.use("/api/v1/chat", chatRouter);
app.use("/api/v1/opportunities", opportunityRouter);
app.use("/api/v1/forum", forumRouter);
app.use("/api/v1/events", eventRouter);
app.use("/api/v1/success-stories", successStoryRouter);
app.use("/api/v1/reports", reportRouter);

// Health check endpoints
app.get("/", (req, res) => {
  res.status(200).json({ status: "ok", message: "Alumni Connect API is online", timestamp: new Date().toISOString() });
});

app.get("/api/v1/health", (req, res) => {
  res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
});

// Machine-readable API description (OpenAPI 3.1), for API clients and automated testing
app.get(["/api/v1/openapi.json", "/openapi.json"], (req, res) => {
  res.status(200).json(openApiDocument);
});

// Fallback JSON 404 handler for undefined routes
app.use((req, res) => {
  res.status(404).json({
    statusCode: 404,
    message: `Endpoint not found: Cannot ${req.method} ${req.originalUrl}`,
    success: false,
  });
});

export { app };
