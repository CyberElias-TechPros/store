/**
 * Minimal SMTP client over cloudflare:sockets (implicit TLS, port 465).
 * Only what we need for Gmail AUTH LOGIN → MAIL FROM → RCPT TO → DATA.
 * The conversation builder is pure and unit-tested; the socket I/O is thin.
 */

export interface SmtpConfig {
  hostname?: string;
  port?: number;
  user: string;
  pass: string;
}

export interface SmtpMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
}

/** RFC 5322 message body (pure — unit-tested). */
export function buildMessage(msg: SmtpMessage): string {
  const from = `<${msg.from}>`;
  const to = `<${msg.to}>`;
  const date = new Date().toUTCString();
  // Dot-stuffing: lines starting with "." must be escaped in DATA.
  const body = msg.text
    .split(/\r?\n/)
    .map((line) => (line.startsWith(".") ? `.${line}` : line))
    .join("\r\n");
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Date: ${date}`,
    `Subject: ${msg.subject}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="utf-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    body,
  ].join("\r\n");
}

export function base64(input: string): string {
  return btoa(input);
}

/** Send one message via Gmail SMTP. Throws on failure. */
export async function sendGmail(creds: SmtpConfig & SmtpMessage): Promise<void> {
  const { connect } = await import("cloudflare:sockets");
  const hostname = creds.hostname ?? "smtp.gmail.com";
  const port = creds.port ?? 465;

  const socket = connect({ hostname, port }, { secureTransport: "on", allowHalfOpen: false });
  const writer = socket.writable.getWriter();
  const reader = socket.readable.getReader();
  let buffer = "";

  const write = async (line: string) => {
    await writer.write(new TextEncoder().encode(`${line}\r\n`));
  };

  /** Read server replies until a line with " <code> " terminator (no continuation). */
  const expect = async (codes: number[]): Promise<string> => {
    for (;;) {
      const newlineIdx = buffer.indexOf("\n");
      if (newlineIdx === -1) {
        const { value, done } = await reader.read();
        if (done) throw new Error("SMTP connection closed unexpectedly");
        buffer += new TextDecoder().decode(value);
        continue;
      }
      const line = buffer.slice(0, newlineIdx).trimEnd();
      buffer = buffer.slice(newlineIdx + 1);
      const match = /^(\d{3})[ -]/.exec(line);
      if (!match) continue;
      const code = Number(match[1]);
      if (line[3] === " ") {
        if (!codes.includes(code)) throw new Error(`SMTP unexpected: ${line}`);
        return line;
      }
      // continuation line (e.g. EHLO multiline) — keep reading
    }
  };

  try {
    await expect([220]);
    await write("EHLO localhost");
    await expect([250]);
    await write("AUTH LOGIN");
    await expect([334]);
    await write(base64(creds.user));
    await expect([334]);
    await write(base64(creds.pass));
    await expect([235]);
    await write(`MAIL FROM:<${creds.from}>`);
    await expect([250]);
    await write(`RCPT TO:<${creds.to}>`);
    await expect([250]);
    await write("DATA");
    await expect([354]);
    await write(
      buildMessage({ from: creds.from, to: creds.to, subject: creds.subject, text: creds.text }),
    );
    await write(".");
    await expect([250]);
    await write("QUIT");
  } finally {
    try {
      writer.releaseLock();
      reader.releaseLock();
      socket.close();
    } catch {
      // already closed
    }
  }
}
