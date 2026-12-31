const isProduction = process.env.NODE_ENV === "production";

const authCookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: isProduction ? "none" : "lax",
  path: "/",
};

const clearAuthCookie = (res) => res.clearCookie("token", authCookieOptions);

module.exports = { authCookieOptions, clearAuthCookie };
