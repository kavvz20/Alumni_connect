/**
 * OpenAPI 3.1 description of the Alumni Connect REST API, served at GET /api/v1/openapi.json.
 *
 * Keep this in sync with src/routes/*.js: tests/openapi.test.js fails if a route exists in the
 * code but not here (or the other way round), and checks that every operation marked as
 * requiring a session really refuses requests without one.
 */

const PRODUCTION_URL = "https://alumni-connect-i8ux.onrender.com";

// ---------------------------------------------------------------------------
// Small builders
// ---------------------------------------------------------------------------
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema, description = "Success") => ({ description, content: { "application/json": { schema } } });
const err = (description) => ({ $ref: `#/components/responses/${description}` });
const body = (schema, required = true) => ({ required, content: { "application/json": { schema } } });
const idParam = (name, what) => ({
  name,
  in: "path",
  required: true,
  description: `MongoDB ObjectId of the ${what}`,
  schema: { type: "string", pattern: "^[a-fA-F0-9]{24}$", example: "64b000000000000000000001" },
});
const q = (name, schema, description) => ({ name, in: "query", required: false, schema, ...(description && { description }) });
const PAGE = q("page", { type: "integer", minimum: 1, default: 1 }, "Page number (1 or more)");
const LIMIT = (def = 10) => q("limit", { type: "integer", minimum: 1, maximum: 100, default: def }, "Page size (1 to 100)");
const envelope = (data) => ({
  type: "object",
  required: ["success"],
  properties: { success: { type: "boolean", const: true }, message: { type: "string" }, data },
});
const listOf = (schema) => envelope({ type: "array", items: schema });
const paged = (schema) => ({
  ...listOf(schema),
  properties: { ...listOf(schema).properties, pagination: ref("Pagination") },
});

const SESSION = [{ bearerAuth: [] }];
const OPTIONAL_SESSION = [{ bearerAuth: [] }, {}];

/** Operation with the standard error responses for its access level. */
const op = ({ tag, summary, description, security, admin, complete, params, requestBody, responses }) => {
  const out = {
    tags: [tag],
    summary,
    ...(description && { description }),
    ...(security && { security }),
    ...(params && { parameters: params }),
    ...(requestBody && { requestBody }),
    responses: { ...responses },
  };
  if (security === SESSION) out.responses["401"] = err("Unauthorized");
  if (admin || complete) out.responses["403"] = err("Forbidden");
  if (complete) {
    out.description = `${out.description ? `${out.description} ` : ""}Alumni must have a complete profile (name, LinkedIn URL, batch and branch); otherwise 403 with code PROFILE_INCOMPLETE.`;
  }
  if (admin) out.description = `${out.description ? `${out.description} ` : ""}Administrator only.`;
  out.responses["500"] = err("ServerError");
  return out;
};

// ---------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------
export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "Alumni Connect API",
    version: "1.0.0",
    description:
      "REST API of Alumni Connect, a verified alumni network for Thapar Institute of Engineering & Technology. " +
      "Most write operations need a session token: sign in with POST /api/v1/auth/google (a Firebase Google ID token) " +
      "or POST /api/v1/auth/login, then send `Authorization: Bearer <token>`. Identity is taken only from that token. " +
      "Admin rights belong only to the emails configured on the server. Real-time chat also uses Socket.io " +
      "(events join-conversation, send-message, receive-message), which OpenAPI does not describe.",
    contact: { name: "Team Dicypher", url: "https://github.com/kavvz20/Alumni_connect" },
  },
  servers: [
    { url: PRODUCTION_URL, description: "Production (Render)" },
    { url: "http://localhost:8000", description: "Local development" },
  ],
  tags: [
    { name: "System" }, { name: "Auth" }, { name: "Users" }, { name: "Alumni" }, { name: "Verification" },
    { name: "LinkedIn" }, { name: "Mentorship" }, { name: "Referrals" }, { name: "Chat" },
    { name: "Opportunities" }, { name: "Forum" }, { name: "Events" }, { name: "Success Stories" }, { name: "Reports" },
  ],
  paths: {
    // ----------------------------------------------------------- System
    "/": {
      get: op({ tag: "System", summary: "API status", responses: { 200: json(ref("Status"), "API is online") } }),
    },
    "/api/v1/health": {
      get: op({ tag: "System", summary: "Health check", responses: { 200: json(ref("Status"), "Healthy") } }),
    },
    "/api/v1/openapi.json": {
      get: op({ tag: "System", summary: "This OpenAPI document", responses: { 200: json({ type: "object" }, "OpenAPI 3.1 document") } }),
    },
    "/openapi.json": {
      get: op({ tag: "System", summary: "This OpenAPI document (short alias)", responses: { 200: json({ type: "object" }, "OpenAPI 3.1 document") } }),
    },

    // ----------------------------------------------------------- Auth
    "/api/v1/auth/google": {
      post: op({
        tag: "Auth",
        summary: "Sign in with Google",
        description:
          "Exchanges a Firebase Google ID token for a session. New accounts are created only here (students need an @thapar.edu account unless pre-registered). There is no email-and-password sign-up.",
        requestBody: body({
          type: "object",
          required: ["idToken"],
          properties: {
            idToken: { type: "string", description: "Firebase Google ID token" },
            requestedRole: { type: "string", enum: ["student", "alumni", "admin"], description: "Required for a new account" },
          },
        }),
        responses: {
          200: json(ref("SessionResponse"), "Signed in to an existing account"),
          201: json(ref("SessionResponse"), "New account created"),
          400: err("BadRequest"),
          401: err("Unauthorized"),
          403: err("Forbidden"),
          409: err("Conflict"),
          503: json(ref("Error"), "Google sign-in is not configured on the server"),
        },
      }),
    },
    "/api/v1/auth/login": {
      post: op({
        tag: "Auth",
        summary: "Sign in with email and password",
        description: "Only for accounts that have set a password on their profile.",
        requestBody: body(ref("LoginRequest")),
        responses: { 200: json(ref("SessionResponse"), "Signed in"), 400: err("BadRequest"), 401: err("Unauthorized") },
      }),
    },
    "/api/v1/auth/me": {
      get: op({
        tag: "Auth",
        summary: "Current user",
        security: SESSION,
        responses: { 200: json(envelope({ type: "object", properties: { user: ref("User") } }), "The signed-in user") },
      }),
    },

    // ----------------------------------------------------------- Users
    "/api/v1/users/login": {
      post: op({
        tag: "Users",
        summary: "Sign in with email and password (alias of /api/v1/auth/login)",
        requestBody: body(ref("LoginRequest")),
        responses: { 200: json(ref("SessionResponse"), "Signed in"), 400: err("BadRequest"), 401: err("Unauthorized") },
      }),
    },
    "/api/v1/users": {
      get: op({
        tag: "Users",
        summary: "List users",
        description: "Alumni with incomplete profiles are visible only to administrators.",
        security: SESSION,
        params: [q("role", { type: "string", enum: ["student", "alumni", "admin"] })],
        responses: { 200: json(listOf(ref("User")), "Users") },
      }),
    },
    "/api/v1/users/onboard": {
      post: op({
        tag: "Users",
        summary: "Create one account",
        description: "No password is created; the person signs in with Google using this email.",
        security: SESSION,
        admin: true,
        requestBody: body({
          type: "object",
          required: ["role", "name", "email"],
          properties: {
            role: { type: "string", enum: ["student", "alumni"] },
            name: { type: "string" },
            email: { type: "string", format: "email" },
            linkedinUrl: { type: "string" },
            batch: { type: "integer" },
            branch: { type: "string" },
            degree: { type: "string" },
            evidenceToken: { type: "string", description: "Token from POST /api/v1/alumni/parse-linkedin-pdf" },
          },
        }),
        responses: { 201: json(envelope(ref("User")), "Account created"), 400: err("BadRequest"), 409: err("Conflict") },
      }),
    },
    "/api/v1/users/bulk-onboard": {
      post: op({
        tag: "Users",
        summary: "Create accounts in bulk (CSV import)",
        security: SESSION,
        admin: true,
        requestBody: body({
          type: "object",
          required: ["users"],
          properties: {
            users: {
              type: "array",
              minItems: 1,
              items: {
                type: "object",
                required: ["name", "email"],
                properties: {
                  name: { type: "string" },
                  email: { type: "string", format: "email" },
                  role: { type: "string", enum: ["student", "alumni"], default: "student" },
                  linkedinUrl: { type: "string" },
                  batch: { type: ["integer", "string"] },
                  branch: { type: "string" },
                  degree: { type: "string" },
                  currentCompany: { type: "string" },
                  currentRole: { type: "string" },
                  industry: { type: "string" },
                  bio: { type: "string" },
                },
              },
            },
          },
        }),
        responses: { 200: json(envelope({ type: "object" }), "Import summary (created and skipped rows)"), 400: err("BadRequest") },
      }),
    },
    "/api/v1/users/{userId}": {
      get: op({
        tag: "Users",
        summary: "Public profile",
        description: "An alumnus with an incomplete profile is hidden (404) from everyone but themselves and administrators.",
        security: OPTIONAL_SESSION,
        params: [idParam("userId", "user")],
        responses: { 200: json(envelope(ref("User")), "Profile"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
      patch: op({
        tag: "Users",
        summary: "Update a profile",
        description: "Only the user themselves or an administrator. Changing your own existing password requires currentPassword.",
        security: SESSION,
        params: [idParam("userId", "user")],
        requestBody: body(ref("ProfileUpdate")),
        responses: { 200: json(envelope(ref("User")), "Updated profile"), 400: err("BadRequest"), 403: err("Forbidden"), 404: err("NotFound") },
      }),
      delete: op({
        tag: "Users",
        summary: "Delete an account",
        security: SESSION,
        admin: true,
        params: [idParam("userId", "user")],
        responses: { 200: json(envelope({ type: "object" }), "Deleted"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },
    "/api/v1/users/{userId}/verify": {
      patch: op({
        tag: "Users",
        summary: "Set an alumnus's verified flag (legacy; prefer PATCH /api/v1/verification/{userId})",
        security: SESSION,
        admin: true,
        params: [idParam("userId", "user")],
        requestBody: body({ type: "object", properties: { isVerified: { type: "boolean", default: true } } }, false),
        responses: { 200: json(envelope(ref("User")), "Updated"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },

    // ----------------------------------------------------------- Alumni
    "/api/v1/alumni": {
      get: op({
        tag: "Alumni",
        summary: "Alumni directory",
        description: "Lists only alumni with complete profiles.",
        params: [
          q("search", { type: "string" }, "Text search over name, company, role, industry and skills"),
          q("branch", { type: "string" }),
          q("batch", { type: "integer" }),
          q("industry", { type: "string" }),
          q("currentRole", { type: "string" }),
          q("company", { type: "string" }),
          q("skills", { type: "string" }, "Comma-separated skills"),
          q("isVerified", { type: "string", enum: ["true", "false"] }),
          PAGE,
          LIMIT(10),
        ],
        responses: { 200: json(paged(ref("User")), "Alumni"), 400: err("BadRequest") },
      }),
    },
    "/api/v1/alumni/match": {
      post: op({
        tag: "Alumni",
        summary: "Rank alumni for a student's career goal",
        description: "Keyword-based ranking of alumni who are open to mentorship calls.",
        security: OPTIONAL_SESSION,
        complete: true,
        requestBody: body({
          type: "object",
          required: ["careerGoal"],
          properties: {
            careerGoal: { type: "string" },
            branch: { type: "string" },
            skills: { type: "array", items: { type: "string" } },
            industry: { type: "string" },
            limit: { type: "integer", minimum: 1, maximum: 20, default: 5 },
          },
        }),
        responses: { 200: json(listOf({ type: "object" }), "Ranked alumni"), 400: err("BadRequest") },
      }),
    },
    "/api/v1/alumni/scrape-linkedin": {
      post: op({
        tag: "Alumni",
        summary: "Parse pasted LinkedIn profile text",
        description: "Fetching LinkedIn URLs is disabled (LinkedIn does not permit scraping); with only a URL the server answers 400 and asks for the PDF export.",
        security: OPTIONAL_SESSION,
        requestBody: body({ type: "object", properties: { linkedinUrl: { type: "string" }, rawText: { type: "string" } } }),
        responses: { 200: json(envelope({ type: "object" }), "Parsed fields"), 400: err("BadRequest") },
      }),
    },
    "/api/v1/alumni/parse-linkedin-pdf": {
      post: op({
        tag: "Alumni",
        summary: "Read a LinkedIn profile PDF export",
        description:
          "Send the PDF as base64 (pdfBase64) or its text (rawText). With a PDF, the response includes an evidenceToken: the server's signed copy of the parse, bound to the signed-in user, which can later be stored as verification evidence. Nothing is saved by this call.",
        security: OPTIONAL_SESSION,
        requestBody: body({
          type: "object",
          properties: {
            pdfBase64: { type: "string", description: "PDF file as base64, optionally a data: URL" },
            rawText: { type: "string", description: "Text of a LinkedIn PDF export" },
          },
        }),
        responses: {
          200: json(
            {
              ...envelope(ref("LinkedinExtract")),
              properties: { ...envelope(ref("LinkedinExtract")).properties, source: { type: "string" }, evidenceToken: { type: "string" } },
            },
            "Extracted profile fields"
          ),
          400: err("BadRequest"),
        },
      }),
    },

    // ----------------------------------------------------------- Verification
    "/api/v1/verification/me": {
      get: op({
        tag: "Verification",
        summary: "My verification status and checks",
        security: SESSION,
        responses: { 200: json(envelope({ type: "object" }), "Status, score and checks (without admin-only details)") },
      }),
    },
    "/api/v1/verification": {
      get: op({
        tag: "Verification",
        summary: "Verification queue",
        security: SESSION,
        admin: true,
        params: [
          q("status", { type: "string", enum: ["open", "pending", "needs_manual_review", "verified", "rejected", "all"], default: "open" }),
          q("search", { type: "string" }),
          PAGE,
          LIMIT(20),
        ],
        responses: { 200: json(paged(ref("User")), "Alumni with their scores") },
      }),
    },
    "/api/v1/verification/rescore-all": {
      post: op({ tag: "Verification", summary: "Recompute every alumnus's score", security: SESSION, admin: true, responses: { 200: json(envelope({ type: "object" }), "Summary") } }),
    },
    "/api/v1/verification/model": {
      get: op({ tag: "Verification", summary: "Active scoring method and ML model status", security: SESSION, admin: true, responses: { 200: json(envelope({ type: "object" }), "Model information") } }),
    },
    "/api/v1/verification/{userId}": {
      get: op({
        tag: "Verification",
        summary: "Verification detail for one alumnus",
        security: SESSION,
        admin: true,
        params: [idParam("userId", "alumnus")],
        responses: { 200: json(envelope({ type: "object" }), "Profile, evidence, record, checks and decision history"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
      patch: op({
        tag: "Verification",
        summary: "Record a verification decision",
        description: "Only administrators can verify or reject; a rejection needs a note, which the alumnus sees. Each decision is stored as a training label.",
        security: SESSION,
        admin: true,
        params: [idParam("userId", "alumnus")],
        requestBody: body({
          type: "object",
          required: ["decision"],
          properties: {
            decision: { type: "string", enum: ["pending", "needs_manual_review", "verified", "rejected"] },
            note: { type: "string", maxLength: 1000 },
          },
        }),
        responses: { 200: json(envelope({ type: "object" }), "Decision saved"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },
    "/api/v1/verification/{userId}/rescore": {
      post: op({
        tag: "Verification",
        summary: "Recompute one alumnus's score",
        security: SESSION,
        admin: true,
        params: [idParam("userId", "alumnus")],
        responses: { 200: json(envelope({ type: "object" }), "New score"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },

    // ----------------------------------------------------------- LinkedIn (optional official sign-in)
    "/api/v1/linkedin/status": {
      get: op({
        tag: "LinkedIn",
        summary: "Whether official Sign In with LinkedIn is configured",
        responses: { 200: json(envelope({ type: "object", properties: { configured: { type: "boolean" } } }), "Status") },
      }),
    },
    "/api/v1/linkedin/connect": {
      get: op({
        tag: "LinkedIn",
        summary: "Start connecting a LinkedIn account",
        security: SESSION,
        responses: {
          200: json(envelope({ type: "object", properties: { url: { type: "string", format: "uri" } } }), "LinkedIn authorization URL"),
          503: json(ref("Error"), "LinkedIn sign-in is not configured"),
        },
      }),
    },
    "/api/v1/linkedin/callback": {
      get: op({
        tag: "LinkedIn",
        summary: "OAuth callback from LinkedIn",
        description: "Always redirects back to the frontend's /profile page with ?linkedin=connected|no_photo|cancelled|in_use|expired|error.",
        params: [q("code", { type: "string" }), q("state", { type: "string" }), q("error", { type: "string" })],
        responses: { 302: { description: "Redirect to the frontend" } },
      }),
    },

    // ----------------------------------------------------------- Mentorship
    "/api/v1/mentorship-requests": {
      post: op({
        tag: "Mentorship",
        summary: "Request a mentorship call",
        description: "Students only. At most one active request per student and alumnus.",
        security: SESSION,
        complete: true,
        requestBody: body({
          type: "object",
          required: ["alumniId", "agenda"],
          properties: { alumniId: { type: "string", pattern: "^[a-fA-F0-9]{24}$" }, agenda: { type: "string" } },
        }),
        responses: { 201: json(envelope(ref("MentorshipRequest")), "Request created"), 400: err("BadRequest"), 404: err("NotFound"), 409: err("Conflict") },
      }),
      get: op({
        tag: "Mentorship",
        summary: "My mentorship requests",
        security: SESSION,
        complete: true,
        params: [q("status", { type: "string", enum: ["pending", "accepted", "rejected", "cancelled", "completed"] })],
        responses: { 200: json(listOf(ref("MentorshipRequest")), "Requests"), 400: err("BadRequest") },
      }),
    },
    "/api/v1/mentorship-requests/{requestId}/status": {
      patch: op({
        tag: "Mentorship",
        summary: "Change a request's status",
        description:
          "pending → accepted or rejected only by the alumnus; pending → cancelled only by the student; accepted → completed by either participant.",
        security: SESSION,
        complete: true,
        params: [idParam("requestId", "mentorship request")],
        requestBody: body({ type: "object", required: ["status"], properties: { status: { type: "string", enum: ["accepted", "rejected", "cancelled", "completed"] } } }),
        responses: { 200: json(envelope(ref("MentorshipRequest")), "Updated"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },
    "/api/v1/mentorship-requests/{requestId}/schedule": {
      patch: op({
        tag: "Mentorship",
        summary: "Schedule the call",
        description: "Either participant; when the alumnus schedules a pending request it is also accepted.",
        security: SESSION,
        complete: true,
        params: [idParam("requestId", "mentorship request")],
        requestBody: body({
          type: "object",
          required: ["meetingScheduledAt", "meetingLink"],
          properties: {
            meetingScheduledAt: { type: "string", format: "date-time" },
            meetingLink: { type: "string", format: "uri" },
            googleCalendarEventId: { type: "string" },
          },
        }),
        responses: { 200: json(envelope(ref("MentorshipRequest")), "Scheduled"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },

    // ----------------------------------------------------------- Referrals
    "/api/v1/referral-requests": {
      post: op({
        tag: "Referrals",
        summary: "Ask an alumnus for a referral",
        description: "Students only. At most one active request per student, alumnus, company and job.",
        security: SESSION,
        complete: true,
        requestBody: body({
          type: "object",
          required: ["alumniId", "companyName", "jobLink", "email", "resumeUrl"],
          properties: {
            alumniId: { type: "string", pattern: "^[a-fA-F0-9]{24}$" },
            opportunityId: { type: "string", pattern: "^[a-fA-F0-9]{24}$" },
            companyName: { type: "string" },
            jobId: { type: "string" },
            jobLink: { type: "string", format: "uri" },
            email: { type: "string", format: "email" },
            resumeUrl: { type: "string", format: "uri" },
          },
        }),
        responses: { 201: json(envelope(ref("ReferralRequest")), "Request created"), 400: err("BadRequest"), 404: err("NotFound"), 409: err("Conflict") },
      }),
      get: op({
        tag: "Referrals",
        summary: "My referral requests",
        security: SESSION,
        complete: true,
        params: [q("status", { type: "string", enum: ["pending", "approved", "rejected", "cancelled"] })],
        responses: { 200: json(listOf(ref("ReferralRequest")), "Requests"), 400: err("BadRequest") },
      }),
    },
    "/api/v1/referral-requests/{requestId}/status": {
      patch: op({
        tag: "Referrals",
        summary: "Change a referral request's status",
        description: "pending → approved or rejected only by the alumnus; pending → cancelled only by the student.",
        security: SESSION,
        complete: true,
        params: [idParam("requestId", "referral request")],
        requestBody: body({ type: "object", required: ["status"], properties: { status: { type: "string", enum: ["approved", "rejected", "cancelled"] } } }),
        responses: { 200: json(envelope(ref("ReferralRequest")), "Updated"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },

    // ----------------------------------------------------------- Chat
    "/api/v1/chat/conversations": {
      post: op({
        tag: "Chat",
        summary: "Start (or reopen) a one-to-one conversation",
        security: SESSION,
        complete: true,
        requestBody: body({ type: "object", required: ["participantId"], properties: { participantId: { type: "string", pattern: "^[a-fA-F0-9]{24}$" } } }),
        responses: { 200: json(envelope(ref("Conversation")), "Existing conversation"), 201: json(envelope(ref("Conversation")), "New conversation"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
      get: op({ tag: "Chat", summary: "My conversations", security: SESSION, complete: true, responses: { 200: json(listOf(ref("Conversation")), "Conversations") } }),
    },
    "/api/v1/chat/conversations/{conversationId}/messages": {
      post: op({
        tag: "Chat",
        summary: "Send a message",
        description: "Only the two participants of the conversation.",
        security: SESSION,
        complete: true,
        params: [idParam("conversationId", "conversation")],
        requestBody: body({ type: "object", required: ["text"], properties: { text: { type: "string", minLength: 1 } } }),
        responses: { 201: json(envelope(ref("Message")), "Message saved"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
      get: op({
        tag: "Chat",
        summary: "Message history",
        description: "Only the two participants of the conversation.",
        security: SESSION,
        complete: true,
        params: [idParam("conversationId", "conversation"), PAGE, LIMIT(50)],
        responses: { 200: json(paged(ref("Message")), "Messages"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },

    // ----------------------------------------------------------- Opportunities
    "/api/v1/opportunities": {
      post: op({
        tag: "Opportunities",
        summary: "Post an opportunity",
        description: "Alumni only.",
        security: SESSION,
        complete: true,
        requestBody: body({
          type: "object",
          required: ["type", "title", "description"],
          properties: {
            type: { type: "string", enum: ["internship", "job", "hackathon", "referral", "workshop"] },
            title: { type: "string" },
            description: { type: "string" },
            applyLink: { type: "string", format: "uri" },
            company: { type: "string" },
          },
        }),
        responses: { 201: json(envelope(ref("Opportunity")), "Created"), 400: err("BadRequest") },
      }),
      get: op({
        tag: "Opportunities",
        summary: "List opportunities",
        params: [
          q("type", { type: "string", enum: ["internship", "job", "hackathon", "referral", "workshop"] }),
          q("company", { type: "string" }),
          q("search", { type: "string" }),
          PAGE,
          LIMIT(10),
        ],
        responses: { 200: json(paged(ref("Opportunity")), "Opportunities"), 400: err("BadRequest") },
      }),
    },
    "/api/v1/opportunities/{opportunityId}": {
      get: op({
        tag: "Opportunities",
        summary: "One opportunity",
        params: [idParam("opportunityId", "opportunity")],
        responses: { 200: json(envelope(ref("Opportunity")), "Opportunity"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },

    // ----------------------------------------------------------- Forum
    "/api/v1/forum/posts": {
      post: op({
        tag: "Forum",
        summary: "Ask a question",
        security: SESSION,
        complete: true,
        requestBody: body({ type: "object", required: ["question"], properties: { question: { type: "string" }, tags: { type: "array", items: { type: "string" } } } }),
        responses: { 201: json(envelope(ref("ForumPost")), "Created"), 400: err("BadRequest") },
      }),
      get: op({
        tag: "Forum",
        summary: "List questions",
        params: [q("tag", { type: "string" }), q("search", { type: "string" }), PAGE, LIMIT(10)],
        responses: { 200: json(paged(ref("ForumPost")), "Questions"), 400: err("BadRequest") },
      }),
    },
    "/api/v1/forum/posts/{postId}": {
      get: op({
        tag: "Forum",
        summary: "One question",
        params: [idParam("postId", "forum post")],
        responses: { 200: json(envelope(ref("ForumPost")), "Question"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },
    "/api/v1/forum/posts/{postId}/comments": {
      post: op({
        tag: "Forum",
        summary: "Answer a question",
        description: "Alumni and administrators only; students cannot answer.",
        security: SESSION,
        complete: true,
        params: [idParam("postId", "forum post")],
        requestBody: body({ type: "object", required: ["text"], properties: { text: { type: "string", minLength: 1 } } }),
        responses: { 201: json(envelope(ref("Comment")), "Answer saved"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
      get: op({
        tag: "Forum",
        summary: "Answers to a question",
        params: [idParam("postId", "forum post"), PAGE, LIMIT(50)],
        responses: { 200: json(paged(ref("Comment")), "Answers"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },

    // ----------------------------------------------------------- Events
    "/api/v1/events": {
      post: op({
        tag: "Events",
        summary: "Create an event",
        security: SESSION,
        admin: true,
        complete: true,
        requestBody: body({
          type: "object",
          required: ["title", "eventDate"],
          properties: {
            title: { type: "string" },
            description: { type: "string" },
            eventDate: { type: "string", format: "date-time" },
            mode: { type: "string", enum: ["online", "offline"], default: "online" },
            link: { type: "string", format: "uri" },
          },
        }),
        responses: { 201: json(envelope(ref("Event")), "Created"), 400: err("BadRequest") },
      }),
      get: op({
        tag: "Events",
        summary: "List events",
        params: [q("mode", { type: "string", enum: ["online", "offline"] }), q("timeframe", { type: "string", enum: ["upcoming", "past"] }), PAGE, LIMIT(10)],
        responses: { 200: json(paged(ref("Event")), "Events"), 400: err("BadRequest") },
      }),
    },
    "/api/v1/events/{eventId}": {
      get: op({
        tag: "Events",
        summary: "One event",
        params: [idParam("eventId", "event")],
        responses: { 200: json(envelope(ref("Event")), "Event"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },

    // ----------------------------------------------------------- Success stories
    "/api/v1/success-stories": {
      post: op({
        tag: "Success Stories",
        summary: "Share a success story",
        description: "Alumni and administrators only.",
        security: SESSION,
        complete: true,
        requestBody: body({
          type: "object",
          required: ["title", "story", "category"],
          properties: {
            title: { type: "string" },
            story: { type: "string" },
            category: { type: "string", enum: ["placement", "internship", "career-transition", "interview-experience"] },
          },
        }),
        responses: { 201: json(envelope(ref("SuccessStory")), "Created"), 400: err("BadRequest") },
      }),
      get: op({
        tag: "Success Stories",
        summary: "List success stories",
        params: [
          q("category", { type: "string", enum: ["placement", "internship", "career-transition", "interview-experience"] }),
          q("search", { type: "string" }),
          PAGE,
          LIMIT(10),
        ],
        responses: { 200: json(paged(ref("SuccessStory")), "Stories"), 400: err("BadRequest") },
      }),
    },
    "/api/v1/success-stories/{storyId}": {
      get: op({
        tag: "Success Stories",
        summary: "One success story",
        params: [idParam("storyId", "success story")],
        responses: { 200: json(envelope(ref("SuccessStory")), "Story"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },

    // ----------------------------------------------------------- Reports
    "/api/v1/reports": {
      post: op({
        tag: "Reports",
        summary: "Report content",
        security: SESSION,
        complete: true,
        requestBody: body({
          type: "object",
          required: ["targetType", "targetId", "reason"],
          properties: {
            targetType: { type: "string", enum: ["user", "forumPost", "comment", "opportunity"] },
            targetId: { type: "string", pattern: "^[a-fA-F0-9]{24}$" },
            reason: { type: "string" },
          },
        }),
        responses: { 201: json(envelope(ref("Report")), "Report filed"), 400: err("BadRequest") },
      }),
      get: op({
        tag: "Reports",
        summary: "Moderation queue",
        security: SESSION,
        admin: true,
        complete: true,
        params: [
          q("status", { type: "string", enum: ["open", "reviewed", "dismissed"] }),
          q("targetType", { type: "string", enum: ["user", "forumPost", "comment", "opportunity"] }),
          PAGE,
          LIMIT(20),
        ],
        responses: { 200: json(paged(ref("Report")), "Reports"), 400: err("BadRequest") },
      }),
    },
    "/api/v1/reports/{reportId}/status": {
      patch: op({
        tag: "Reports",
        summary: "Resolve a report",
        security: SESSION,
        admin: true,
        complete: true,
        params: [idParam("reportId", "report")],
        requestBody: body({ type: "object", required: ["status"], properties: { status: { type: "string", enum: ["open", "reviewed", "dismissed"] } } }),
        responses: { 200: json(envelope(ref("Report")), "Updated"), 400: err("BadRequest"), 404: err("NotFound") },
      }),
    },
  },

  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "Session token from POST /api/v1/auth/google or POST /api/v1/auth/login",
      },
    },
    responses: {
      BadRequest: json(ref("Error"), "Invalid input"),
      Unauthorized: json(ref("Error"), "Missing, invalid or expired session"),
      Forbidden: json(ref("Error"), "Not allowed for this role, or the alumni profile is incomplete"),
      NotFound: json(ref("Error"), "Not found"),
      Conflict: json(ref("Error"), "Duplicate (for example an active request already exists)"),
      ServerError: json(ref("Error"), "Unexpected server error"),
    },
    schemas: {
      Error: {
        type: "object",
        required: ["success", "message"],
        properties: {
          success: { type: "boolean", const: false },
          message: { type: "string" },
          code: { type: "string", description: "For example PROFILE_INCOMPLETE" },
          statusCode: { type: "integer" },
        },
      },
      Status: {
        type: "object",
        required: ["status", "timestamp"],
        properties: { status: { type: "string", const: "ok" }, message: { type: "string" }, timestamp: { type: "string", format: "date-time" } },
      },
      Pagination: {
        type: "object",
        properties: { page: { type: "integer" }, limit: { type: "integer" }, total: { type: "integer" }, totalPages: { type: "integer" } },
      },
      LoginRequest: {
        type: "object",
        required: ["email", "password"],
        properties: { email: { type: "string", format: "email" }, password: { type: "string" } },
      },
      SessionResponse: envelope({
        type: "object",
        required: ["user", "token"],
        properties: { user: ref("User"), token: { type: "string" }, isNewUser: { type: "boolean" } },
      }),
      User: {
        type: "object",
        description: "Public view of an account. Passwords, Google IDs, verification evidence and admin records are never included.",
        properties: {
          _id: { type: "string" },
          role: { type: "string", enum: ["student", "alumni", "admin"] },
          name: { type: "string" },
          email: { type: "string" },
          branch: { type: "string" },
          batch: { type: "integer" },
          skills: { type: "array", items: { type: "string" } },
          linkedinUrl: { type: "string" },
          githubUrl: { type: "string" },
          profilePicture: { type: "string" },
          bio: { type: "string" },
          currentCompany: { type: "string" },
          currentRole: { type: "string" },
          industry: { type: "string" },
          areasOfExpertise: { type: "array", items: { type: "string" } },
          experience: { type: "array", items: { type: "object" } },
          education: { type: "array", items: { type: "object" } },
          availableForMentorshipCalls: { type: "boolean" },
          willingToRefer: { type: "boolean" },
          isVerified: { type: "boolean" },
          profileCompleted: { type: "boolean" },
          isAdmin: { type: "boolean" },
          verification: { type: "object", description: "Status, score and checks (admin-only details removed)" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      ProfileUpdate: {
        type: "object",
        properties: {
          name: { type: "string" },
          branch: { type: "string" },
          batch: { type: "integer" },
          skills: { type: "array", items: { type: "string" } },
          linkedinUrl: { type: "string" },
          githubUrl: { type: "string" },
          bio: { type: "string" },
          currentCompany: { type: "string" },
          currentRole: { type: "string" },
          industry: { type: "string" },
          areasOfExpertise: { type: "array", items: { type: "string" } },
          experience: { type: "array", items: { type: "object" } },
          education: { type: "array", items: { type: "object" } },
          availableForMentorshipCalls: { type: "boolean" },
          willingToRefer: { type: "boolean" },
          careerGoal: { type: "string" },
          resumeUrl: { type: "string" },
          profilePicture: { type: "string" },
          evidenceToken: { type: "string", description: "From POST /api/v1/alumni/parse-linkedin-pdf; stored as verification evidence" },
          newPassword: { type: "string", minLength: 6 },
          currentPassword: { type: "string" },
        },
      },
      LinkedinExtract: {
        type: "object",
        properties: {
          name: { type: "string" },
          currentCompany: { type: "string" },
          currentRole: { type: "string" },
          linkedinUrl: { type: "string" },
          batch: { type: ["integer", "null"] },
          branch: { type: "string" },
          skills: { type: "array", items: { type: "string" } },
          experience: { type: "array", items: { type: "object" } },
          education: { type: "array", items: { type: "object" } },
          fieldsFound: { type: "array", items: { type: "string" } },
          fieldsInferred: { type: "array", items: { type: "string" } },
        },
      },
      MentorshipRequest: {
        type: "object",
        properties: {
          _id: { type: "string" },
          studentId: {},
          alumniId: {},
          agenda: { type: "string" },
          status: { type: "string", enum: ["pending", "accepted", "rejected", "cancelled", "completed"] },
          meetingScheduledAt: { type: "string", format: "date-time" },
          meetingLink: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      ReferralRequest: {
        type: "object",
        properties: {
          _id: { type: "string" },
          studentId: {},
          alumniId: {},
          opportunityId: {},
          companyName: { type: "string" },
          jobId: { type: "string" },
          jobLink: { type: "string" },
          email: { type: "string" },
          resumeUrl: { type: "string" },
          status: { type: "string", enum: ["pending", "approved", "rejected", "cancelled"] },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      Conversation: {
        type: "object",
        properties: { _id: { type: "string" }, participantOneId: {}, participantTwoId: {}, createdAt: { type: "string", format: "date-time" } },
      },
      Message: {
        type: "object",
        properties: { _id: { type: "string" }, conversationId: { type: "string" }, senderId: {}, text: { type: "string" }, sentAt: { type: "string", format: "date-time" } },
      },
      Opportunity: {
        type: "object",
        properties: {
          _id: { type: "string" },
          postedBy: {},
          type: { type: "string", enum: ["internship", "job", "hackathon", "referral", "workshop"] },
          title: { type: "string" },
          description: { type: "string" },
          applyLink: { type: "string" },
          company: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      ForumPost: {
        type: "object",
        properties: { _id: { type: "string" }, authorId: {}, question: { type: "string" }, tags: { type: "array", items: { type: "string" } }, commentCount: { type: "integer" }, createdAt: { type: "string", format: "date-time" } },
      },
      Comment: {
        type: "object",
        properties: { _id: { type: "string" }, postId: { type: "string" }, authorId: {}, text: { type: "string" }, createdAt: { type: "string", format: "date-time" } },
      },
      Event: {
        type: "object",
        properties: {
          _id: { type: "string" },
          organizerId: {},
          title: { type: "string" },
          description: { type: "string" },
          eventDate: { type: "string", format: "date-time" },
          mode: { type: "string", enum: ["online", "offline"] },
          link: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      SuccessStory: {
        type: "object",
        properties: {
          _id: { type: "string" },
          authorId: {},
          title: { type: "string" },
          story: { type: "string" },
          category: { type: "string", enum: ["placement", "internship", "career-transition", "interview-experience"] },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      Report: {
        type: "object",
        properties: {
          _id: { type: "string" },
          reportedBy: {},
          targetType: { type: "string", enum: ["user", "forumPost", "comment", "opportunity"] },
          targetId: { type: "string" },
          reason: { type: "string" },
          status: { type: "string", enum: ["open", "reviewed", "dismissed"] },
          createdAt: { type: "string", format: "date-time" },
        },
      },
    },
  },
};

export default openApiDocument;
