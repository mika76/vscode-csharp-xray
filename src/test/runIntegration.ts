/**
 * Runs the integration tests in a separate VS Code window on the sample project.
 *
 * Uses the VS Code you have installed and copies the C# extension from your own extensions
 * folder, so nothing is downloaded. The test window gets its own profile under .vscode-test/.
 *
 * Environment overrides: VSCODE_PATH (the VS Code executable), VSCODE_EXTENSIONS (extensions folder).
 * WITH_DEVKIT=1 also loads C# Dev Kit (off by default, so the C# extension runs on its own).
 * TEST_DOTNET_DIR puts that .NET folder first on PATH for the test window. With WITH_DEVKIT=1 it
 * defaults to Microsoft's install location on macOS: C# Dev Kit can't load Homebrew's .NET runtime
 * into its Microsoft-signed process ("different Team IDs").
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { runTests } from '@vscode/test-electron';

const root = path.resolve(__dirname, '../..');
const testDir = path.join(root, '.vscode-test');
const withDevKit = process.env.WITH_DEVKIT === '1';
const needed = ['ms-dotnettools.csharp', 'ms-dotnettools.vscode-dotnet-runtime', ...(withDevKit ? ['ms-dotnettools.csdevkit'] : [])];

function defaultVsCodePath(): string {
    switch (process.platform) {
        case 'darwin':
            return '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
        case 'win32':
            return path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe');
        default:
            return '/usr/share/code/code';
    }
}

/** Copies the newest installed version of each needed extension into the test extensions folder. */
function prepareExtensions(): string {
    const source = process.env.VSCODE_EXTENSIONS ?? path.join(os.homedir(), '.vscode', 'extensions');
    const target = path.join(testDir, 'extensions');
    fs.mkdirSync(target, { recursive: true });
    const installed = fs.readdirSync(source);
    let copied = false;
    for (const id of needed) {
        const newest = installed.filter(name => name.toLowerCase().startsWith(`${id}-`)).sort().at(-1);
        if (!newest) {
            throw new Error(`${id} is not installed in ${source}`);
        }
        const dest = path.join(target, newest);
        if (!fs.existsSync(dest)) {
            console.log(`Copying ${newest} into ${target}`);
            // FICLONE makes copy-on-write clones where the file system supports it (APFS, Btrfs).
            fs.cpSync(path.join(source, newest), dest, { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
            copied = true;
        }
    }
    if (copied) {
        // VS Code's registry of this folder. A folder it doesn't list gets marked "removed", so let it rescan.
        for (const file of ['extensions.json', '.obsolete']) {
            fs.rmSync(path.join(target, file), { force: true });
        }
    }
    return target;
}

function prepareUserData(): string {
    const userData = path.join(testDir, withDevKit ? 'user-data-devkit' : 'user-data');
    fs.mkdirSync(path.join(userData, 'User'), { recursive: true });
    fs.writeFileSync(path.join(userData, 'User', 'settings.json'), JSON.stringify({
        'dotnet.defaultSolution': 'Sample.slnx',
        'extensions.autoUpdate': false,
        'extensions.autoCheckUpdates': false,
        'telemetry.telemetryLevel': 'off',
        'security.workspace.trust.enabled': false,
        // VS Code on macOS takes PATH from the login shell, so also name the runtime explicitly.
        ...(testDotnetDir ? {
            'dotnetAcquisitionExtension.existingDotnetPath': ['ms-dotnettools.csharp', 'ms-dotnettools.csdevkit']
                .map(extensionId => ({ extensionId, path: path.join(testDotnetDir, 'dotnet') })),
        } : {}),
    }, null, 2));
    return userData;
}

/** The language server loads TemplateGenerator from its build output, so it must be built first. */
function buildSample(): void {
    console.log('Building sample/');
    execFileSync('dotnet', ['build', path.join(root, 'sample', 'Sample.slnx'), '-v', 'q', '-nologo'], { stdio: 'inherit' });
}

const testDotnetDir = process.env.TEST_DOTNET_DIR
    ?? (withDevKit && process.platform === 'darwin' && fs.existsSync('/usr/local/share/dotnet/dotnet') ? '/usr/local/share/dotnet' : undefined);

/** Puts the chosen .NET first on PATH for the test window (after the sample is built). */
function useDotnet(): void {
    const dir = testDotnetDir;
    if (dir) {
        console.log(`.NET for the test window: ${dir}`);
        process.env.PATH = `${dir}${path.delimiter}${process.env.PATH ?? ''}`;
        process.env.DOTNET_ROOT = dir;
    }
}

async function main(): Promise<void> {
    console.log(`C# Dev Kit: ${withDevKit ? 'on' : 'off'}`);
    buildSample();
    useDotnet();
    const vscodeExecutablePath = process.env.VSCODE_PATH ?? defaultVsCodePath();
    try {
        await runTests({
            vscodeExecutablePath,
            extensionDevelopmentPath: root,
            extensionTestsPath: path.join(__dirname, 'integration', 'index.js'),
            launchArgs: [
                path.join(root, 'sample'),
                '--extensions-dir', prepareExtensions(),
                '--user-data-dir', prepareUserData(),
                ...(withDevKit ? [] : ['--disable-extension', 'ms-dotnettools.csdevkit']),
            ],
            extensionTestsEnv: { WITH_DEVKIT: withDevKit ? '1' : '' },
        });
    } catch (err) {
        console.error('Integration tests failed:', err);
        process.exit(1);
    }
}

void main();
