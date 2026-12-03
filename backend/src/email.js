import nodemailer from "nodemailer";

export function createEmailDelivery(config) {
  if (config.emailDeliveryMode === "local") {
    return {
      async send({ to, subject, text }) {
        console.log(`[local-email] to=${to} subject=${subject} text=${text}`);
        return { accepted: true, mode: "local" };
      },
    };
  }

  if (!config.smtpHost || !config.smtpUser || !config.smtpPass) {
    throw new Error("SMTP_EMAIL_HOST, SMTP_EMAIL_USER, and SMTP_EMAIL_PASS are required in smtp mode.");
  }

  const transporter = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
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
