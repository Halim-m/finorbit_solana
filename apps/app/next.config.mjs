/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // plain files behind a tiny static container; every page reads its data in the browser from the API
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  transpilePackages: ["@finscope/app-core"],
};

export default nextConfig;
