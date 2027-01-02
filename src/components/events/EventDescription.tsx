import styles from "./event-experience.module.css";

const bullet = /^\s*[-•]\s+/;
const sectionHeading = /^[^\p{L}\p{N}*]*\*\*([^*]+)\*\*\s*$/u;

function emphasis(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/).map((part, index) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={index}>{part.slice(2, -2)}</strong> : part,
  );
}

export function EventDescription({ text }: { text: string }) {
  return (
    <div className={styles.description}>
      {text.trim().split(/\r?\n[ \t]*\r?\n/).filter(Boolean).map((block, index) => {
        const lines = block.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        const heading = lines[0]?.match(sectionHeading)?.[1];
        const body = heading ? lines.slice(1) : lines;
        return <div className={styles.descriptionBlock} key={index}>
          {heading && <h3>{heading}</h3>}
          {body.length > 0 && (body.every(line => bullet.test(line))
            ? <ul>{body.map((line, item) => <li key={item}>{emphasis(line.replace(bullet, ""))}</li>)}</ul>
            : <p>{emphasis(body.join("\n"))}</p>)}
        </div>;
      })}
    </div>
  );
}
