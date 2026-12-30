import axios from "axios";
import { installRequestLogging } from "./requestLogging";

const aiBaseUrl = axios.create({
  baseURL: process.env.REACT_APP_AI_BASE_URL || "http://localhost:8081/ai/chat",
  timeout: 120000,
  headers: {
    "Content-Type": "application/json",
  },
});

installRequestLogging(aiBaseUrl, "ai");

export default aiBaseUrl;
