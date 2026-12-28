# Include inside the dedicated HTTPS server block only. Keep the site's certificate settings.
# This site has one app upstream. Do not retain a second location / block.
location ^~ / {
    if ($scheme != https) { return 403; }
    access_log off;
    client_max_body_size 36m;
    proxy_pass http://127.0.0.1:18899;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
    set $gala_test_connection "";
    if ($http_upgrade != "") { set $gala_test_connection "upgrade"; }
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $gala_test_connection;
    proxy_connect_timeout 5s;
    proxy_read_timeout 90s;
    proxy_send_timeout 90s;
    proxy_cache off;
    proxy_buffering off;
    proxy_redirect off;
}
