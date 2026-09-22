/**
 * Forms-only email test (contact, consortium, volunteer).
 * Usage: node scripts/test-forms-only.mjs [test-email] [base-url]
 */
import { readFileSync } from "fs";
import { resolve } from "path";

const BASE = process.argv[3] || process.env.TEST_BASE_URL || "http://127.0.0.1:1324";
const TEST_EMAIL = process.argv[2] || "test-forms@example.com";

const envPath = resolve(process.cwd(), ".env.local");
for (const line of readFileSync(envPath, "utf8").split("\n")) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim();
}

const results = [];
function pass(name, detail = "") {
  results.push({ name, ok: true, detail });
  console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ""}`);
}
function fail(name, detail = "") {
  results.push({ name, ok: false, detail });
  console.error(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function post(path, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json();
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

console.log(`\nBase: ${BASE}`);
console.log(`Test email: ${TEST_EMAIL}\n`);

console.log("=== 1. SMTP ===");
try {
  const nodemailer = (await import("nodemailer")).default;
  const port = parseInt(process.env.SMTP_PORT || "587", 10);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE === "true" || port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  await transport.verify();
  pass("SMTP verify", process.env.SMTP_HOST);
} catch (e) {
  fail("SMTP verify", e.message);
}

console.log("\n=== 2. Forms ===");
const forms = [
  {
    name: "Contact",
    body: {
      formType: "contact",
      name: "QA Contact",
      email: TEST_EMAIL,
      phone: "555-0100",
      subject: "QA Contact Subject",
      message: "Automated contact form test — thank-you email check.",
    },
  },
  {
    name: "Consortium",
    body: {
      formType: "consortium",
      name: "QA Consortium",
      email: TEST_EMAIL,
      phone: "555-0200",
      subject: "Founding Partnership",
      message: "Automated consortium inquiry — thank-you email check.",
      details: {
        Organization: "QA Test Corp",
        "Title / Role": "Director",
        "Area of Interest": "Founding Partnership",
      },
    },
  },
  {
    name: "Volunteer",
    body: {
      formType: "volunteer",
      name: "QA Volunteer",
      email: TEST_EMAIL,
      phone: "555-0300",
      subject: "Volunteer Application — Outreach Volunteer",
      message: "Automated volunteer application — thank-you email check.",
      details: {
        "Preferred Role": "Outreach Volunteer",
        Availability: "Weekends",
      },
    },
  },
];

const refs = [];
for (const form of forms) {
  try {
    const res = await post("/api/forms/submit", form.body);
    if (res.ok && res.data.referenceId) {
      pass(form.name, res.data.referenceId);
      refs.push(res.data.referenceId);
    } else {
      fail(form.name, res.data.error || JSON.stringify(res.data));
    }
  } catch (e) {
    fail(form.name, e.message);
  }
  // Small delay to avoid Gmail rate limits
  await new Promise((r) => setTimeout(r, 1500));
}

console.log("\n=== 3. DB notification flags ===");
try {
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(process.env.DATABASE_URL);
  const rows = await sql`
    SELECT reference_id, form_type, admin_notified, user_notified
    FROM form_submissions
    WHERE reference_id = ANY(${refs})
    ORDER BY created_at DESC
  `;
  for (const row of rows) {
    const ok = row.admin_notified && row.user_notified;
    const detail = `admin=${row.admin_notified} user=${row.user_notified}`;
    if (ok) pass(`${row.form_type} emails sent`, detail);
    else fail(`${row.form_type} emails sent`, detail);
  }
  if (!rows.length) fail("DB lookup", "no matching submissions");
} catch (e) {
  fail("DB check", e.message);
}

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok).length;
console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
if (failed) {
  results.filter((r) => !r.ok).forEach((r) => console.log(`  - ${r.name}: ${r.detail}`));
  process.exit(1);
}
console.log(`\nCheck inbox (and spam) for thank-you emails at: ${TEST_EMAIL}`);
console.log(`Admin notifications should also be at: ${process.env.FORMS_ADMIN_INBOX || process.env.SMTP_USER}`);
