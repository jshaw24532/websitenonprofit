import fs from "node:fs";
import { neon } from "@neondatabase/serverless";

for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([^#=]+)=(.*)$/);
  if (m) process.env[m[1].trim()] = m[2].trim();
}

const sql = neon(process.env.DATABASE_URL);

const subs = await sql`
  SELECT reference_id, form_type, email, admin_notified, user_notified, created_at
  FROM form_submissions
  ORDER BY created_at DESC
  LIMIT 10
`;
console.log("Recent form submissions:");
console.table(subs);
