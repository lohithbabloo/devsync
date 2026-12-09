import axios from "axios";
import { installRequestLogging } from "./requestLogging";

const baseUrl = axios.create({
  baseURL: "http://localhost:8080/",
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

baseUrl.interceptors.request.use((config) => {
  config.headers = config.headers || {};

  // CSRF token
  const xsrfToken = document.cookie
    .split("; ")
    .find((row) => row.startsWith("XSRF-TOKEN="))
    ?.split("=")[1];

  if (xsrfToken) {
    config.headers["X-XSRF-TOKEN"] = decodeURIComponent(xsrfToken);
  }

  return config;
});

installRequestLogging(baseUrl, "authify");

export default baseUrl;
