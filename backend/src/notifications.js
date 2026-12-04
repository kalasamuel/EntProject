function preferencesFrom(row) {
  const value = row?.preferences_json;
  if (!value) return {};
  if (typeof value === "string") {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  }
  return typeof value === "object" ? value : {};
}

function isChannelEnabled(channel, preferences, eventPreference) {
  if (eventPreference === false) return false;
  if (eventPreference && typeof eventPreference === "object"
      && eventPreference[channel] === false) return false;
  if (channel === "in_app") return preferences.in_app_enabled !== false;
  return preferences.email_enabled !== false;
}

function deliveryErrorCode(error) {
  return typeof error?.code === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(error.code)
    ? error.code
    : "DELIVERY_FAILED";
}

export function createNotificationService({ pool, email, logger = console }) {
  async function notifyUser({
    userId,
    organisationId = null,
    title,
    body,
    eventType = "general",
    destination = "/",
    dedupeKey,
    channels = ["in_app", "email"],
  }) {
    const cleanTitle = typeof title === "string" ? title.trim() : "";
    const cleanBody = typeof body === "string" ? body.trim() : "";
    if (typeof userId !== "string" || !userId || !cleanTitle || cleanTitle.length > 200
        || !cleanBody || cleanBody.length > 4000) {
      throw new Error("A recipient, title, and body are required for a notification.");
    }

    const recipient = await pool.query(
      "SELECT id,email FROM users WHERE id=$1 AND status='active' AND deleted_at IS NULL",
      [userId],
    );
    if (!recipient.rows.length) return { notifications: [], suppressed: true };

    const preferenceResult = await pool.query(
      "SELECT in_app_enabled,email_enabled,preferences_json FROM notification_preferences WHERE user_id=$1",
      [userId],
    );
    const preferences = preferenceResult.rows[0] || {};
    const eventPreferences = preferencesFrom(preferences);
    const eventPreference = eventPreferences[eventType];
    const selectedChannels = [...new Set(channels)]
      .filter((channel) => ["in_app", "email"].includes(channel))
      .filter((channel) => isChannelEnabled(channel, preferences, eventPreference));
    const notifications = [];

    for (const channel of selectedChannels) {
      const channelDedupeKey = typeof dedupeKey === "string" && dedupeKey
        ? `${dedupeKey.slice(0, 150)}:${userId}:${channel}`.slice(0, 200)
        : null;
      const inserted = await pool.query(`
        INSERT INTO notifications
          (organisation_id,user_id,title,body,channel,status,event_type,destination,dedupe_key)
        VALUES ($1,$2,$3,$4,$5,'pending',$6,$7,$8)
        ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
        RETURNING id
      `, [
        organisationId,
        userId,
        cleanTitle,
        cleanBody,
        channel,
        eventType,
        destination,
        channelDedupeKey,
      ]);
      if (!inserted.rows.length) {
        const existing = await pool.query(
          "SELECT id,status FROM notifications WHERE dedupe_key=$1",
          [channelDedupeKey],
        );
        if (existing.rows.length) {
          notifications.push({ id: existing.rows[0].id, status: existing.rows[0].status, duplicate: true });
        }
        continue;
      }

      const notificationId = inserted.rows[0].id;
      await pool.query(`
        INSERT INTO notification_deliveries (notification_id,channel,status)
        VALUES ($1,$2,'queued')
      `, [notificationId, channel]);

      if (channel === "in_app") {
        await pool.query(`
          UPDATE notifications
          SET status='delivered',delivered_at=now(),attempt_count=attempt_count+1,updated_at=now()
          WHERE id=$1
        `, [notificationId]);
        await pool.query(`
          UPDATE notification_deliveries
          SET status='delivered',attempted_at=now(),delivered_at=now()
          WHERE notification_id=$1 AND channel='in_app'
        `, [notificationId]);
      } else {
        try {
          if (!email) throw Object.assign(new Error("Email provider is unavailable."), { code: "EMAIL_PROVIDER_UNAVAILABLE" });
          const delivery = await email.send({
            to: recipient.rows[0].email,
            subject: cleanTitle,
            text: cleanBody,
          });
          await pool.query(`
            UPDATE notifications
            SET status='delivered',delivered_at=now(),attempt_count=attempt_count+1,updated_at=now()
            WHERE id=$1
          `, [notificationId]);
          await pool.query(`
            UPDATE notification_deliveries
            SET status='delivered',provider_reference=$2,attempted_at=now(),delivered_at=now()
            WHERE notification_id=$1 AND channel='email'
          `, [notificationId, delivery?.mode || "configured-provider"]);
        } catch (error) {
          const code = deliveryErrorCode(error);
          logger.error("Notification email delivery failed.", { eventType, code });
          await pool.query(`
            UPDATE notifications
            SET status='failed',failed_at=now(),error=$2,
                attempt_count=attempt_count+1,updated_at=now()
            WHERE id=$1
          `, [notificationId, code]);
          await pool.query(`
            UPDATE notification_deliveries
            SET status='failed',error=$2,attempted_at=now()
            WHERE notification_id=$1 AND channel='email'
          `, [notificationId, code]);
        }
      }

      const saved = await pool.query(
        "SELECT id,status,channel,delivered_at FROM notifications WHERE id=$1",
        [notificationId],
      );
      notifications.push(saved.rows[0]);
    }
    return { notifications, suppressed: selectedChannels.length === 0 };
  }

  async function notifyAddress({ email: address, ...notification }) {
    const normalizedEmail = typeof address === "string" ? address.trim().toLowerCase() : "";
    if (!normalizedEmail) return { notifications: [], suppressed: true };
    const user = await pool.query(
      "SELECT id FROM users WHERE email=$1 AND status='active' AND deleted_at IS NULL",
      [normalizedEmail],
    );
    if (!user.rows.length) return { notifications: [], suppressed: true };
    return notifyUser({ ...notification, userId: user.rows[0].id });
  }

  async function notifyOrganisationRoles({ organisationId, roles, ...notification }) {
    if (!organisationId || !Array.isArray(roles) || roles.length === 0) return [];
    const members = await pool.query(`
      SELECT DISTINCT om.user_id
      FROM organisation_memberships om
      JOIN roles r ON r.id=om.role_id
      WHERE om.organisation_id=$1 AND om.status='active'
        AND r.name IN (${roles.map((_role, index) => `$${index + 2}`).join(",")})
    `, [organisationId, ...roles]);
    const results = [];
    for (const member of members.rows) {
      results.push(await notifyUser({ ...notification, organisationId, userId: member.user_id }));
    }
    return results;
  }

  async function notifyPlatformAdmins(notification) {
    const admins = await pool.query("SELECT user_id FROM platform_administrators");
    const results = [];
    for (const admin of admins.rows) {
      results.push(await notifyUser({ ...notification, userId: admin.user_id }));
    }
    return results;
  }

  return { notifyUser, notifyAddress, notifyOrganisationRoles, notifyPlatformAdmins };
}
