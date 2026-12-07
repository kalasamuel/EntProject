import nodemailer from "nodemailer";

export function createEmailDelivery(config, { logger = console } = {}) {
  const mode = config.emailDeliveryMode || "local";
  if (!["local", "smtp", "brevo"].includes(mode)) {
    throw new Error("EMAIL_DELIVERY_MODE must be 'local', 'smtp' or 'brevo'.");
  }

  if (mode === "local") {
    if (config.nodeEnv === "production") {
      throw new Error("Local email simulation is disabled in production; configure SMTP delivery.");
    }
    return {
      async send() {
        logger.info("[local-email] simulated delivery");
        return { accepted: true, mode: "local" };
      },
    };
  }

  if (mode === "brevo") return createBrevoDelivery(config);

  if (!config.smtpHost || !config.smtpUser || !config.smtpPass) {
    throw new Error("SMTP_EMAIL_HOST, SMTP_EMAIL_USER, and SMTP_EMAIL_PASS are required in smtp mode.");
  }
  assertSender(config);

  const transporter = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    requireTLS: config.nodeEnv === "production" && !config.smtpSecure,
    auth: { user: config.smtpUser, pass: config.smtpPass },
  });

  return {
    async send({ to, subject, text }) {
      await transporter.sendMail({
        from: config.emailFrom,
        to,
        subject,
        text,
      });
      return { accepted: true, mode: "smtp" };
    },
  };
}

function assertSender(config) {
  if (config.nodeEnv === "production"
    && (!config.emailFrom || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(config.emailFrom)
      || config.emailFrom.endsWith("@localhost"))) {
    throw new Error("A valid production EMAIL_FROM address is required for email delivery.");
  }
}

// Brevo's HTTP API, for hosts that block outgoing SMTP ports.
function createBrevoDelivery(config, fetchImpl = (...args) => globalThis.fetch(...args)) {
  if (!config.brevoApiKey) {
    throw new Error("BREVO_API_KEY is required in brevo mode.");
  }
  assertSender(config);
  return {
    async send({ to, subject, text }) {
      const response = await fetchImpl("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": config.brevoApiKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          sender: { email: config.emailFrom, name: config.emailFromName || "EdTech" },
          to: [{ email: to }],
          subject,
          textContent: text,
        }),
      });
      if (!response.ok) {
        throw new Error(`Brevo email delivery failed with status ${response.status}.`);
      }
      return { accepted: true, mode: "brevo" };
    },
  };
}

export { createBrevoDelivery };
