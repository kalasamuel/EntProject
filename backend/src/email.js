import nodemailer from "nodemailer";

export function createEmailDelivery(config, { logger = console } = {}) {
  const mode = config.emailDeliveryMode || "local";
  if (!["local", "smtp"].includes(mode)) {
    throw new Error("EMAIL_DELIVERY_MODE must be 'local' or 'smtp'.");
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

  if (!config.smtpHost || !config.smtpUser || !config.smtpPass) {
    throw new Error("SMTP_EMAIL_HOST, SMTP_EMAIL_USER, and SMTP_EMAIL_PASS are required in smtp mode.");
  }
  if (config.nodeEnv === "production"
    && (!config.emailFrom || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(config.emailFrom)
      || config.emailFrom.endsWith("@localhost"))) {
    throw new Error("A valid production EMAIL_FROM address is required for SMTP delivery.");
  }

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
