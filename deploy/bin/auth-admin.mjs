// Supabase Auth admin calls, run inside the stack's network by deploy/bin/users.
//   create <email>   (password in env PASSWORD)   -> prints the user id
//   password <email> (password in env PASSWORD)
//   list
const { AUTH_URL, SERVICE_ROLE_KEY, PASSWORD } = process.env;
const [cmd, email] = process.argv.slice(2);
const headers = { Authorization: `Bearer ${SERVICE_ROLE_KEY}`, apikey: SERVICE_ROLE_KEY, "Content-Type": "application/json" };

async function call(method, path, body) {
  const res = await fetch(`${AUTH_URL}${path}`, { method, headers, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${data.msg ?? data.message ?? JSON.stringify(data)}`);
  return data;
}
async function findUser(email) {
  for (let page = 1; ; page++) {
    const { users } = await call("GET", `/admin/users?page=${page}&per_page=500`);
    const u = users.find((x) => x.email?.toLowerCase() === email.toLowerCase());
    if (u) return u;
    if (users.length < 500) throw new Error(`no user ${email}`);
  }
}
function needPassword() {
  if (!PASSWORD || PASSWORD.length < 8) throw new Error("password must be at least 8 characters");
  return PASSWORD;
}

try {
  if (cmd === "create") {
    const u = await call("POST", "/admin/users", { email, password: needPassword(), email_confirm: true });
    console.log(u.id);
  } else if (cmd === "password") {
    const u = await findUser(email);
    await call("PUT", `/admin/users/${u.id}`, { password: needPassword() });
    console.log(`password changed for ${u.email}`);
  } else if (cmd === "list") {
    for (let page = 1; ; page++) {
      const { users } = await call("GET", `/admin/users?page=${page}&per_page=500`);
      for (const u of users) console.log(`${u.email}\t${u.id}\t${u.last_sign_in_at ?? "never signed in"}`);
      if (users.length < 500) break;
    }
  } else {
    throw new Error("usage: create <email> | password <email> | list");
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
