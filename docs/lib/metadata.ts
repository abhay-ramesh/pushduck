export const baseUrl =
  process.env.NODE_ENV === "development"
    ? new URL("http://localhost:3000")
    : new URL("https://pushduck.org");

export const siteTitle = "Pushduck: file uploads that skip your server";

export const siteDescription =
  "Typed file uploads from the browser straight to your own S3-compatible bucket. For Next.js and any framework that speaks Request and Response.";
