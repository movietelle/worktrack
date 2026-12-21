import { ImageResponse } from "next/og";
import { BrandMarkOg } from "@/lib/seo/brand-mark-og";

export const size = {
  width: 180,
  height: 180,
};
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <BrandMarkOg />
    </div>,
    { ...size },
  );
}
