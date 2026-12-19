$mariadbBin = "C:\Program Files\MariaDB 13.1\bin\mariadbd.exe"
$dataDir = "C:\Program Files\MariaDB 13.1\data"
if (!(Test-Path $mariadbBin)) {
  Write-Error "MariaDB binary not found at $mariadbBin"
  exit 1
}
Write-Host "Starting MariaDB on port 3306 using datadir $dataDir..."
& $mariadbBin --datadir="$dataDir" --port=3306 --console