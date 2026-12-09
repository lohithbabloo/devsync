import { useEffect, useState } from "react";
import baseUrl from "../../app/ApiClient";

function RepositoryList() {
  const [repos, setRepos] = useState([]);

  useEffect(() => {
    const loadRepos = async () => {
      try {
        const response = await baseUrl.get("/api/v1/github/repos");
        setRepos(response.data || []);
      } catch (error) {
        // API failures are logged centrally without request payloads.
      }
    };

    loadRepos();
  }, []);

  return (
    <ul>
      {repos.map((repo) => (
        <li key={repo.id}>{repo.name}</li>
      ))}
    </ul>
  );
}

export default RepositoryList;
