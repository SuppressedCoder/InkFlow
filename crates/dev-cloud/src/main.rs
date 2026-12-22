//! Usage: `dev-cloud <Postgres server> <port>`, then point InkFlow at it with
//! `INKFLOW_SYNC_URL`. Any email signs in with the code 123456.

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args().skip(1);
    let server = args.next().ok_or("Name a Postgres server.")?;
    let port = args.next().map_or(Ok(4400), |p| p.parse())?;
    let cloud = dev_cloud::Cloud::start(&server, port).await?;
    println!("{}", cloud.url);
    std::future::pending().await
}
