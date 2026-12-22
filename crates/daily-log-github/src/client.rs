use crate::{GitHubError, GitHubRepository};
use reqwest::{
    header::{ACCEPT, AUTHORIZATION, LINK, RETRY_AFTER, USER_AGENT},
    Client, Response, StatusCode,
};
use serde::de::DeserializeOwned;
use std::{sync::Arc, time::Duration};
use tokio::{sync::Semaphore, time::sleep};
use url::Url;

const API_ROOT: &str = "https://api.github.com/";
const MAX_ATTEMPTS: usize = 5;

#[derive(Debug, Clone)]
pub struct GitHubClientConfig {
    pub token: String,
    pub user_agent: String,
    pub max_concurrent_requests: usize,
    pub max_pages_per_endpoint: usize,
    pub request_timeout: Duration,
}

impl GitHubClientConfig {
    pub fn new(token: impl Into<String>) -> Self {
        Self {
            token: token.into(),
            user_agent: "Daily-Log/0.1 (+https://github.com/michaelkage/Daily-Log)".into(),
            max_concurrent_requests: 8,
            max_pages_per_endpoint: 100,
            request_timeout: Duration::from_secs(30),
        }
    }
}

#[derive(Clone)]
pub struct GitHubClient {
    http: Client,
    token: Arc<str>,
    base_url: Url,
    permits: Arc<Semaphore>,
    max_pages: usize,
    user_agent: Arc<str>,
}

impl GitHubClient {
    pub fn new(config: GitHubClientConfig) -> Result<Self, GitHubError> {
        if config.token.trim().is_empty() {
            return Err(GitHubError::EmptyToken);
        }
        let base_url =
            Url::parse(API_ROOT).map_err(|error| GitHubError::InvalidUrl(error.to_string()))?;
        let http = Client::builder().timeout(config.request_timeout).build()?;

        Ok(Self {
            http,
            token: Arc::from(config.token),
            base_url,
            permits: Arc::new(Semaphore::new(config.max_concurrent_requests.max(1))),
            max_pages: config.max_pages_per_endpoint.max(1),
            user_agent: Arc::from(config.user_agent),
        })
    }

    /// Fetch one endpoint and deserialize its JSON response.
    pub async fn get_json<T: DeserializeOwned>(&self, endpoint: &str) -> Result<T, GitHubError> {
        let url = self.resolve(endpoint)?;
        let response = self.get_response(url).await?;
        Ok(response.json::<T>().await?)
    }

    /// Fetch every page exposed by GitHub's RFC 5988 Link response header.
    /// The hard page limit prevents accidental infinite scans and partial publication.
    pub async fn get_paginated<T: DeserializeOwned>(
        &self,
        endpoint: &str,
    ) -> Result<Vec<T>, GitHubError> {
        let mut next = Some(self.resolve(endpoint)?);
        let mut output = Vec::new();
        let mut pages = 0usize;

        while let Some(url) = next.take() {
            if pages == self.max_pages {
                return Err(GitHubError::PageLimit(self.max_pages));
            }
            pages += 1;

            let response = self.get_response(url).await?;
            let next_url = response
                .headers()
                .get(LINK)
                .and_then(|value| value.to_str().ok())
                .and_then(next_link)
                .map(|value| self.resolve(&value))
                .transpose()?;

            let mut batch: Vec<T> = response.json().await?;
            output.append(&mut batch);
            next = next_url;
        }

        Ok(output)
    }

    /// Discover every repository visible to the authenticated account, including
    /// owned, collaborated, and organization-member repositories.
    pub async fn discover_repositories(&self) -> Result<Vec<GitHubRepository>, GitHubError> {
        self.get_paginated(
            "user/repos?visibility=all&affiliation=owner,collaborator,organization_member&sort=updated&per_page=100",
        )
        .await
    }

    fn resolve(&self, endpoint: &str) -> Result<Url, GitHubError> {
        let url = self
            .base_url
            .join(endpoint)
            .map_err(|error| GitHubError::InvalidUrl(error.to_string()))?;
        if url.scheme() != "https"
            || url.host_str() != Some("api.github.com")
            || url.port().is_some()
            || !url.username().is_empty()
            || url.password().is_some()
        {
            return Err(GitHubError::InvalidUrl(
                "authenticated requests must target https://api.github.com".into(),
            ));
        }
        Ok(url)
    }

    async fn get_response(&self, url: Url) -> Result<Response, GitHubError> {
        let mut attempt = 0usize;
        loop {
            let permit = self
                .permits
                .acquire()
                .await
                .expect("semaphore is never closed");
            let result = self
                .http
                .get(url.clone())
                .header(ACCEPT, "application/vnd.github+json")
                .header(USER_AGENT, self.user_agent.as_ref())
                .header(AUTHORIZATION, format!("Bearer {}", self.token))
                .header("X-GitHub-Api-Version", "2022-11-28")
                .send()
                .await;
            drop(permit);

            let response = match result {
                Ok(response) => response,
                Err(_) if attempt + 1 < MAX_ATTEMPTS => {
                    attempt += 1;
                    sleep(backoff(attempt)).await;
                    continue;
                }
                Err(error) => return Err(GitHubError::Transport(error)),
            };

            if response.status().is_success() {
                return Ok(response);
            }

            let status = response.status();
            let retry_after = retry_delay(&response);
            let rate_limited = status == StatusCode::FORBIDDEN
                && response
                    .headers()
                    .get("x-ratelimit-remaining")
                    .is_some_and(|value| value == "0");
            let has_retry_after = response.headers().contains_key(RETRY_AFTER);
            let message = response.text().await.unwrap_or_default();
            let secondary_rate_limited = status == StatusCode::FORBIDDEN
                && (message
                    .to_ascii_lowercase()
                    .contains("secondary rate limit")
                    || message.to_ascii_lowercase().contains("abuse detection"));
            let retryable = status == StatusCode::TOO_MANY_REQUESTS
                || status.is_server_error()
                || rate_limited
                || (status == StatusCode::FORBIDDEN && (has_retry_after || secondary_rate_limited));

            if !retryable || attempt + 1 >= MAX_ATTEMPTS {
                return Err(GitHubError::Api {
                    status: status.as_u16(),
                    message: message.chars().take(1200).collect(),
                });
            }

            attempt += 1;
            let delay = retry_after.unwrap_or_else(|| {
                if secondary_rate_limited {
                    Duration::from_secs(60)
                } else {
                    backoff(attempt)
                }
            });
            sleep(delay).await;
        }
    }
}

fn backoff(attempt: usize) -> Duration {
    Duration::from_millis(
        (500u64.saturating_mul(2u64.saturating_pow(attempt as u32 - 1))).min(30_000),
    )
}

fn retry_delay(response: &Response) -> Option<Duration> {
    if let Some(seconds) = response
        .headers()
        .get(RETRY_AFTER)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok())
    {
        return Some(Duration::from_secs(seconds));
    }

    let remaining = response.headers().get("x-ratelimit-remaining")?;
    if remaining != "0" {
        return None;
    }
    let reset = response
        .headers()
        .get("x-ratelimit-reset")?
        .to_str()
        .ok()?
        .parse::<u64>()
        .ok()?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_secs();
    Some(Duration::from_secs(
        reset.saturating_sub(now).saturating_add(1),
    ))
}

fn next_link(header: &str) -> Option<String> {
    header.split(',').find_map(|part| {
        let mut sections = part.trim().split(';');
        let target = sections.next()?.trim();
        let is_next = sections.any(|section| section.trim() == "rel=\"next\"");
        if !is_next || !target.starts_with('<') || !target.ends_with('>') {
            return None;
        }
        Some(target[1..target.len() - 1].to_owned())
    })
}

#[cfg(test)]
mod tests {
    use super::next_link;

    #[test]
    fn extracts_next_link_without_confusing_last_or_first_relations() {
        let header = "<https://api.github.com/repos/o/r/issues?page=1>; rel=\"prev\", <https://api.github.com/repos/o/r/issues?page=3>; rel=\"next\", <https://api.github.com/repos/o/r/issues?page=9>; rel=\"last\"";
        assert_eq!(
            next_link(header).as_deref(),
            Some("https://api.github.com/repos/o/r/issues?page=3")
        );
    }

    #[test]
    fn returns_none_when_there_is_no_next_page() {
        assert_eq!(
            next_link("<https://api.github.com/repos/o/r/issues?page=1>; rel=\"last\""),
            None
        );
    }
}
