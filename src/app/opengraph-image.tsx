import { ImageResponse } from "next/og";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/seo/site";

export const alt = SITE_NAME;
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        backgroundColor: "#f8fbfe",
        padding: "80px 96px",
        borderLeft: "16px solid #2757a8",
      }}
    >
      <div
        style={{
          fontSize: 108,
          fontWeight: 600,
          letterSpacing: "-2px",
          color: "#121823",
          lineHeight: 1,
        }}
      >
        {SITE_NAME}
      </div>
      <div
        style={{
          marginTop: 32,
          fontSize: 38,
          lineHeight: 1.35,
          color: "#3d4a63",
          maxWidth: 920,
        }}
      >
        {SITE_DESCRIPTION}
      </div>
    </div>,
    { ...size },
  );
}
