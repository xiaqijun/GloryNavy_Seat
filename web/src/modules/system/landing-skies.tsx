import "./landing-skies.css";

// Only the sky stays fixed. Text, controls and ship plates stay in the
// native scrolling document, even when the visitor skips several chapters.
export function LandingSkies({ chapter }: { chapter: string }) {
  return (
    <div className="landing-worlds" aria-hidden="true">
      <div className="landing-sky landing-scene" data-lit={chapter === "home"}>
        <img className="landing-formation" src="/images/glory-navy-sunrise.webp" alt="" fetchPriority="high" />
      </div>
      <div className="landing-sky landing-nebula" data-lit={chapter === "strength"} />
      {["pvp", "pve", "industry"].map((scene) => (
        <div key={scene} className="landing-sky landing-sector" data-sector={scene}>
          <img src={`/images/gnv-${scene}.webp`} alt="" fetchPriority="low" decoding="async" />
        </div>
      ))}
      <div className="landing-sky landing-hangar" data-lit={chapter === "support"} />
      <div className="landing-sky landing-harbour" data-lit={chapter === "join"}>
        <img src="/images/gnv-join.webp" alt="" fetchPriority="low" decoding="async" />
      </div>
    </div>
  );
}
