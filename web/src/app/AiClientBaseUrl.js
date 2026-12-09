import axios from "axios";
import { installRequestLogging } from "./requestLogging";

const aiBaseUrl = axios.create({
  baseURL: "http://localhost:8081/ai/chat",
  headers: {
    "Content-Type": "application/json",
  },
});

installRequestLogging(aiBaseUrl, "ai");

export default aiBaseUrl;
