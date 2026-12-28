import chalk from "chalk";
import inquirer from "inquirer";

export async function addRouteCommand() {
  console.log(chalk.cyan("Add a new upload route\n"));

  try {
    const { routeName } = await inquirer.prompt([
      {
        type: "input",
        name: "routeName",
        message: 'Route name (e.g., "avatarUpload"):',
        validate: (input: string) => {
          if (!input) return "Route name is required";
          if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(input)) {
            return "Route name must be a valid JavaScript identifier";
          }
          return true;
        },
      },
    ]);

    const { fileType } = await inquirer.prompt([
      {
        type: "list",
        name: "fileType",
        message: "What type of files will this route handle?",
        choices: [
          { name: "Images (.jpg, .png, .webp)", value: "image" },
          { name: "Documents (.pdf, .doc, .txt)", value: "document" },
          { name: "Any file type", value: "file" },
          { name: "Custom configuration", value: "custom" },
        ],
      },
    ]);

    console.log(chalk.green("\nRoute configuration generated!\n"));
    console.log(
      chalk.cyan(
        "Add this inside upload.createRouter({ ... }) in your upload route:",
      ),
    );
    console.log(chalk.gray("----------------------------------------"));

    const routeConfig = generateRouteConfig(routeName, fileType);
    console.log(routeConfig);

    console.log(chalk.gray("----------------------------------------"));
  } catch (error) {
    console.error(chalk.red("Failed to generate route:"), error);
  }
}

export function generateRouteConfig(
  routeName: string,
  fileType: string,
): string {
  const schema: Record<string, string> = {
    image: `upload.image().maxSize("5MB")`,
    document: `upload
    .file()
    .maxSize("10MB")
    .accept(["application/pdf", "application/msword", "text/plain"])`,
    file: `upload.file().maxSize("50MB")`,
  };
  return `  ${routeName}: ${
    schema[fileType] ??
    `upload
    .file()
    .maxSize("10MB")
    .accept(["your/mime-type"])`
  },`;
}
