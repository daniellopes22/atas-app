using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal static class Program
{
    private const int Port = 3000;
    private const string BaseUrl = "http://localhost:3000";
    private static readonly StringBuilder Diagnostics = new StringBuilder();

    [STAThread]
    private static int Main(string[] args)
    {
        bool test = args.Length == 1 && args[0] == "--verificar";
        int port = Port;
        if (test)
        {
            var available = new TcpListener(IPAddress.Loopback, 0);
            available.Start();
            port = ((IPEndPoint)available.LocalEndpoint).Port;
            available.Stop();
        }
        string root = AppDomain.CurrentDomain.BaseDirectory;
        string app = Path.Combine(root, "aplicativo");
        string node = Path.Combine(root, "runtime", "node.exe");
        if (!File.Exists(node) || !File.Exists(Path.Combine(app, "server.js")))
            return Fail("A instalação está incompleta. Extraia novamente todos os arquivos.", test);

        try
        {
            var listener = new TcpListener(IPAddress.Loopback, port);
            listener.Start();
            listener.Stop();
        }
        catch (SocketException)
        {
            return Fail("A porta usada pelo aplicativo já está ocupada. Feche a outra aplicação e tente novamente.", test);
        }

        Process server = null;
        try
        {
            var start = new ProcessStartInfo(node, "server.js");
            start.WorkingDirectory = app;
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            start.RedirectStandardOutput = test;
            start.RedirectStandardError = test;
            start.EnvironmentVariables["HOSTNAME"] = "127.0.0.1";
            start.EnvironmentVariables["PORT"] = port.ToString();
            start.EnvironmentVariables["ATAS_DESKTOP_LOCAL_ONLY"] = "1";
            start.EnvironmentVariables["ATAS_DESKTOP_ALLOW_SHUTDOWN"] = "1";
            start.EnvironmentVariables["NEXTAUTH_URL"] = "http://localhost:" + port;
            start.EnvironmentVariables.Remove("NODE_TLS_REJECT_UNAUTHORIZED");
            start.EnvironmentVariables.Remove("NODE_OPTIONS");
            byte[] secret = new byte[32];
            using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(secret);
            start.EnvironmentVariables["NEXTAUTH_SECRET"] = Convert.ToBase64String(secret);
            server = Process.Start(start);
            if (server == null) return Fail("Não foi possível iniciar o aplicativo.", test);
            if (test)
            {
                server.OutputDataReceived += (sender, e) => { if (e.Data != null) lock (Diagnostics) Diagnostics.AppendLine(e.Data); };
                server.ErrorDataReceived += (sender, e) => { if (e.Data != null) lock (Diagnostics) Diagnostics.AppendLine(e.Data); };
                server.BeginOutputReadLine();
                server.BeginErrorReadLine();
            }

            bool ready = false;
            for (int attempt = 0; attempt < 120 && !server.HasExited; attempt++)
            {
                try
                {
                    var request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/health");
                    request.Host = "localhost:" + port;
                    request.Timeout = 500;
                    request.Proxy = null;
                    using (var response = (HttpWebResponse)request.GetResponse())
                    {
                        ready = response.StatusCode == HttpStatusCode.OK && !server.HasExited;
                    }
                    if (ready) break;
                }
                catch (WebException error)
                {
                    if (test && attempt == 0) lock (Diagnostics) Diagnostics.AppendLine(error.ToString());
                }
                Thread.Sleep(250);
            }
            if (!ready) return Fail("O aplicativo não conseguiu iniciar. Tente novamente.", test);
            if (test) return 0;

            Process.Start(new ProcessStartInfo(BaseUrl) { UseShellExecute = true });
            Application.EnableVisualStyles();
            using (var window = new Form())
            using (var label = new Label())
            using (var close = new Button())
            using (var timer = new System.Windows.Forms.Timer())
            {
                window.Text = "Pesquisa de Atas";
                window.ClientSize = new System.Drawing.Size(410, 145);
                window.FormBorderStyle = FormBorderStyle.FixedDialog;
                window.MaximizeBox = false;
                window.StartPosition = FormStartPosition.CenterScreen;
                label.Text = "O aplicativo está funcionando no navegador.\nMantenha esta janela aberta enquanto estiver usando.";
                label.AutoSize = true;
                label.Location = new System.Drawing.Point(20, 20);
                close.Text = "Encerrar aplicativo";
                close.AutoSize = true;
                close.Location = new System.Drawing.Point(20, 83);
                close.Click += (sender, e) => window.Close();
                window.Controls.Add(label);
                window.Controls.Add(close);
                timer.Interval = 1000;
                timer.Tick += (sender, e) => {
                    if (server.HasExited) {
                        timer.Stop();
                        if (server.ExitCode != 0)
                            MessageBox.Show("O aplicativo foi encerrado inesperadamente. Abra-o novamente.", "Pesquisa de Atas", MessageBoxButtons.OK, MessageBoxIcon.Error);
                        window.Close();
                    }
                };
                timer.Start();
                Application.Run(window);
            }
            return 0;
        }
        catch (Exception error)
        {
            if (test) lock (Diagnostics) Diagnostics.AppendLine(error.ToString());
            return Fail("Não foi possível abrir o aplicativo. Confira se a instalação está completa e tente novamente.", test);
        }
        finally
        {
            if (server != null)
            {
                try
                {
                    if (!server.HasExited) { server.Kill(); server.WaitForExit(5000); }
                }
                catch (InvalidOperationException) { }
                server.Dispose();
            }
        }
    }

    private static int Fail(string message, bool test)
    {
        if (!test) MessageBox.Show(message, "Pesquisa de Atas", MessageBoxButtons.OK, MessageBoxIcon.Error);
        else
        {
            lock (Diagnostics)
                File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "verificacao.log"), message + Environment.NewLine + Diagnostics);
        }
        return 1;
    }
}
