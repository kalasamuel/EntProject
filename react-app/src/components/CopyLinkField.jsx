import { useState } from "react";

// Shows an invitation link that can be copied and shared by hand.
export default function CopyLinkField({ url, label = "Invitation link" }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="copy-link-field" style={{ display: "flex", gap: "8px", alignItems: "center" }}>
      <input
        className="form-control"
        aria-label={label}
        readOnly
        value={url}
        onFocus={(event) => event.target.select()}
        style={{ flex: 1, minWidth: 0 }}
      />
      <button className="btn btn-secondary" type="button" onClick={copy}>
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
