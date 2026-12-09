import HeroMedia from "@/components/event/HeroMedia";
import { fontStack } from "@/lib/eventSettings";
import DraggableBox from "@/components/stage/DraggableBox";
import StockingGrid from "@/components/stage/StockingGrid";
import TreeOverlay from "@/components/stage/TreeOverlay";
import TextPanel from "@/components/stage/TextPanel";
import QuestionScene from "@/components/stage/QuestionScene";
import RevealScene from "@/components/stage/RevealScene";

const cqh = (px) => `${((Number(px) || 0) / 1080) * 100}cqh`;

/**
 * The one 16:9 ceremony stage: Admin preview and projector both render this.
 * All artwork and text sit at template percentages, so they line up at any size.
 */
export default function CeremonyStage({
  settings,
  template,
  phase = "question",
  question = "",
  nominees = [],
  winnerName = "",
  result = null,
  lights = 0,
  star = false,
  showTree = false,
  artUrl = "",
  artAsset = null,
  videoRef = null,
  videoKey = "",
  assets = [],
  edit = null,
  revealMs = null,
  revealSeed = "",
}) {
  const t = template;
  const font = fontStack(t.font_family || settings?.font_family);
  const color = t.text_color || "#f7efdd";
  const accent = settings?.accent_color || "#c9a45f";
  const art =
    artAsset ||
    (artUrl ? { url: artUrl, id: "override" } : assets.find((asset) => asset.id === t.art_asset_id));

  const isResults = phase === "results";
  const isReveal = phase === "reveal" || phase === "applause";

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[#0b1a14]"
      style={{ containerType: "size" }}
    >
      <HeroMedia
        videoUrl={settings?.video_url}
        posterUrl={settings?.poster_url}
        className="absolute inset-0 h-full w-full"
      />
      {settings?.dimming > 0 ? (
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: `rgba(4,10,8,${(settings.dimming / 100).toFixed(3)})` }}
        />
      ) : null}

      {showTree ? (
        <TreeOverlay url={settings?.tree_url} lights={lights} star={star} />
      ) : null}

      {art?.url ? (
        <DraggableBox
          x={t.art_x}
          y={t.art_y}
          w={t.art_w}
          editable={!!edit}
          selected={edit?.selected === "art"}
          onSelect={() => edit?.onSelect?.("art")}
          onChange={(patch) =>
            edit?.onPatch?.({
              ...(patch.x !== undefined ? { art_x: patch.x } : {}),
              ...(patch.y !== undefined ? { art_y: patch.y } : {}),
              ...(patch.w !== undefined ? { art_w: patch.w } : {}),
            })
          }
          label="Artwork"
        >
          {art.kind === "video" ? (
            <video
              key={videoKey || art.url}
              ref={videoRef}
              src={art.url}
              playsInline
              preload="auto"
              className="h-auto w-full object-contain"
              style={{ maxHeight: "60cqh" }}
            />
          ) : (
            <img
              src={art.url}
              alt=""
              className="h-auto w-full object-contain"
              style={{ maxHeight: "60cqh" }}
            />
          )}
        </DraggableBox>
      ) : null}

      <DraggableBox
        x={t.text_x}
        y={t.text_y}
        w={t.text_w}
        editable={!!edit}
        selected={edit?.selected === "text"}
        onSelect={() => edit?.onSelect?.("text")}
        onChange={(patch) =>
          edit?.onPatch?.({
            ...(patch.x !== undefined ? { text_x: patch.x } : {}),
            ...(patch.y !== undefined ? { text_y: patch.y } : {}),
            ...(patch.w !== undefined ? { text_w: patch.w } : {}),
          })
        }
        label="Live text"
      >
        <div
          style={{
            minHeight: "7cqh",
            fontFamily: font,
            color,
            textAlign: t.text_align,
            lineHeight: 1.12,
          }}
        >
          <TextPanel
            variant={isReveal ? "glow" : "card"}
            opacity={t.panel_opacity}
            pad={t.panel_pad}
            accent={accent}
          >
            {isResults ? (
              <>
                <div style={{ fontSize: cqh(t.text_size), fontWeight: 600 }}>
                  {result?.results_title || question || "Results"}
                </div>
                <div
                  style={{
                    fontSize: cqh(t.support_size || t.sub_size),
                    opacity: 0.75,
                    marginTop: "1cqh",
                  }}
                >
                  {result?.total_votes ?? 0} votes cast
                  {result?.tie ? " · it’s a tie!" : ""}
                </div>
              </>
            ) : isReveal ? (
              <RevealScene
                template={t}
                title={result?.results_title || question}
                winnerName={winnerName}
                color={color}
                accent={accent}
                font={font}
              />
            ) : (
              <QuestionScene
                template={t}
                question={question}
                nominees={nominees}
                color={color}
                accent={accent}
                font={font}
              />
            )}
          </TextPanel>
        </div>
      </DraggableBox>

      {isResults ? (
        <DraggableBox
          x={t.stocking_x}
          y={t.stocking_y}
          w={t.stocking_w}
          editable={!!edit}
          selected={edit?.selected === "stockings"}
          onSelect={() => edit?.onSelect?.("stockings")}
          onChange={(patch) => {
            const next = { ...patch };
            if (next.x !== undefined) {
              next.stocking_x = next.x;
              delete next.x;
            }
            if (next.y !== undefined) {
              next.stocking_y = next.y;
              delete next.y;
            }
            if (next.w !== undefined) {
              next.stocking_w = next.w;
              delete next.w;
            }
            edit?.onPatch?.(next);
          }}
          label="Stockings"
        >
          <div className="relative w-full" style={{ height: `${t.stocking_h}cqh` }} />
        </DraggableBox>
      ) : null}

      {isResults ? (
        <StockingGrid
          template={t}
          nominees={result?.nominees || []}
          total={result?.total_votes || 0}
          assets={assets}
          color={color}
          subSize={t.sub_size}
          supportSize={t.support_size || t.sub_size}
          revealMs={revealMs}
          seed={revealSeed}
        />
      ) : null}
    </div>
  );
}