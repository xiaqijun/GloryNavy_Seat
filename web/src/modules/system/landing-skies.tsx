import { msg } from "@/lib/i18n";
import "./landing-skies.css";

// Only the sky stays fixed. Text, controls and ship plates stay in the
// native scrolling document, even when the visitor skips several chapters.
export function LandingSkies({ chapter }: { chapter: string }) {
  return (
    <div className="landing-worlds" aria-hidden="true">
      <div className="landing-sky landing-scene" data-lit={chapter === "home"}>
        <img
          className="landing-formation"
          src="/images/glory-navy-sunrise.webp"
          alt={msg("行星地平线上的日出与远处的新月")}
          fetchPriority="high"
        />
      </div>
      <div className="landing-sky landing-nebula" data-lit={chapter === "strength"} />
      {[
        ["pvp", msg("赤红星云中，行星掠过恒星前方")],
        ["pve", msg("蓝紫色星云中的环形空间遗迹")],
        ["industry", msg("青绿色星云中延伸的小行星带")],
      ].map(([scene, description]) => (
        <div key={scene} className="landing-sky landing-sector" data-sector={scene}>
          <img src={`/images/gnv-${scene}.webp`} alt={description} fetchPriority="low" decoding="async" />
        </div>
      ))}
      <div className="landing-sky landing-hangar" data-lit={chapter === "support"} />
      <div className="landing-sky landing-harbour" data-lit={chapter === "join"}>
        <img
          src="/images/gnv-join.webp"
          alt={msg("蓝色行星上空灯火通明的空间站机库")}
          fetchPriority="low"
          decoding="async"
        />
      </div>
    </div>
  );
}
