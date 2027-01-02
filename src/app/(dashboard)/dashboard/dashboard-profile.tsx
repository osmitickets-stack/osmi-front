"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Camera, Pencil, UserRound } from "lucide-react";
import styles from "./dashboard.module.css";

type Preferences = { name: string; avatar: string };
const empty: Preferences = { name: "", avatar: "" };
const validAvatar = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

function readPreferences(key: string): Preferences {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "null") as Partial<Preferences> | null;
    return {
      name: typeof data?.name === "string" ? data.name.trim().slice(0, 48) : "",
      avatar: typeof data?.avatar === "string" && data.avatar.length <= 96000 && validAvatar.test(data.avatar) ? data.avatar : "",
    };
  } catch {
    return empty;
  }
}

async function prepareAvatar(file: File) {
  if (!imageTypes.has(file.type) || file.size > 4 * 1024 * 1024) throw new Error("Invalid image");
  const image = await createImageBitmap(file);
  try {
    const side = Math.min(image.width, image.height);
    if (side < 16 || image.width * image.height > 24000000) throw new Error("Invalid dimensions");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 192;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("No canvas");
    context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 192, 192);
    const avatar = canvas.toDataURL("image/jpeg", 0.8);
    if (avatar.length > 96000 || !validAvatar.test(avatar)) throw new Error("Invalid output");
    return avatar;
  } finally {
    image.close();
  }
}

export function DashboardProfile({ accountId, isCurrent }: { accountId: string; isCurrent: () => boolean }) {
  const storageKey = "osmi:dashboard-preferences:v1:" + accountId;
  const [saved, setSaved] = useState<Preferences>(empty);
  const [draft, setDraft] = useState<Preferences>(empty);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const profile = editing ? draft : saved;

  useEffect(() => {
    const frame = requestAnimationFrame(() => setSaved(readPreferences(storageKey)));
    return () => cancelAnimationFrame(frame);
  }, [storageKey]);

  async function changePhoto(file: File) {
    setMessage("");
    setPending(true);
    try {
      const avatar = await prepareAvatar(file);
      if (isCurrent()) setDraft(value => ({ ...value, avatar }));
    } catch {
      setMessage("Elige una foto JPG, PNG o WebP de hasta 4 MB.");
    } finally {
      setPending(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isCurrent() || pending) return;
    const next = { name: draft.name.trim(), avatar: draft.avatar };
    try {
      if (next.name || next.avatar) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
      setSaved(next);
      setEditing(false);
      setMessage("Cambios guardados en este navegador.");
    } catch {
      setMessage("No pudimos guardar tus preferencias en este navegador.");
    }
  }

  return (
    <section className={styles.profile} aria-label="Mi perfil">
      <div className={styles.profileIntro}>
        <div className={styles.avatar}>
          {profile.avatar ? (
            // This image is generated in the browser and stays out of the server image optimizer.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.avatar} alt="Tu foto de perfil" width={64} height={64} />
          ) : <UserRound aria-hidden size={28} />}
        </div>
        <div><h2>{profile.name || "Mi perfil"}</h2><p>Tu espacio en OSMI</p></div>
      </div>
      {!editing ? (
        <button className={styles.secondary} type="button" onClick={() => { setDraft(saved); setEditing(true); setMessage(""); }}>
          <Pencil aria-hidden size={16} /> Personalizar perfil
        </button>
      ) : (
        <form className={styles.profileForm} onSubmit={save}>
          <label className={styles.field}>
            <span>Nombre visible</span>
            <input value={draft.name} onChange={event => setDraft(value => ({ ...value, name: event.target.value }))}
              maxLength={48} autoComplete="nickname" placeholder="Cómo quieres que te llamemos" />
          </label>
          <label className={styles.field}>
            <span><Camera aria-hidden size={16} /> Foto de perfil</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={pending} onChange={event => {
              const file = event.target.files?.[0];
              if (file) void changePhoto(file);
            }} />
          </label>
          {draft.avatar && <button className={styles.secondary} type="button" disabled={pending}
            onClick={() => setDraft(value => ({ ...value, avatar: "" }))}>Quitar foto</button>}
          <p>El nombre y la foto se guardan solo en este navegador.</p>
          <div className={styles.actions}>
            <button type="submit" className={styles.action} disabled={pending}>Guardar</button>
            <button type="button" className={styles.secondary} disabled={pending}
              onClick={() => { setEditing(false); setMessage(""); }}>Cancelar</button>
          </div>
        </form>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
