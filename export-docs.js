import fsPromises from "node:fs/promises";
import fs from "node:fs";
import http from "http";
import {Buffer} from "buffer"
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';

// Specify the path to your folder containing the reMarkable content
const folderPath = "./raw/xochitl";

const getDocs = async () => {
  const files = await fsPromises.readdir(folderPath);
  const docs = {};

  for (const file of files) {
    const match = file.match(/^(.*?)\.metadata$/); // Regex to extract ID before the first dot
    if (match && match[1]) {
      const id = match[1];

      let newDir = "";
      let parent = id;

      do {
        let metadata = JSON.parse(
          await fsPromises.readFile(`${folderPath}/${parent}.metadata`, {
            encoding: "utf-8",
          })
        );
        parent = metadata.parent;
        if(parent === "trash") break;
        if (metadata.type === "CollectionType") {
          newDir = `${metadata.visibleName}/${newDir}`;
        }
      } while (parent !== "");

      const documentMetadata = JSON.parse(
        await fsPromises.readFile(`${folderPath}/${id}.metadata`, {
          encoding: "utf-8",
        })
      );
        
      if(parent !== "trash" && documentMetadata.type !== "CollectionType"){
        docs[id] = {
          folder: newDir,
          metadata: documentMetadata
        };
      }

    }
  }
  return docs;
};

// Convert exec to a promise to use with await
const execPromise = promisify(exec);

const downloadDoc = async (id, folder, metadata) => {
  const url = `http://10.11.99.1/download/${id}/pdf`;
  
  // 1. Setup paths exactly as you had them
  const traceFilepath = `./documents/${folder}${id}.txt`;
  
  // 2. Trace Check: Skip if we processed this ID before
  if (fs.existsSync(traceFilepath)) {
    console.log(`Trace already exists. Skipping ${folder}${id}`);
    return; 
  } else {
    console.log(`New file "${metadata.visibleName}" ${id}`);
  }

  // 3. Construct the PDF filename/path
  const filename = `${metadata.visibleName.replaceAll("/", "_")}.pdf`;
  const filepath = folder
    ? `./documents/${folder}${filename}`
    : `./documents/${filename}`;

  console.log(`Adding ${filepath}`);

  // 4. Safety Check: Don't overwrite existing PDF
  if (fs.existsSync(filepath)) {
    const errorMsg = "File has already been downloaded.";
    console.log(errorMsg);
    // Optional: write trace here if you want to mark it as done? 
    // For now I'll just throw to match your original reject behavior.
    throw new Error(errorMsg);
  }

  // 5. Build the Curl Command
  // -s: Silent mode (no progress bar)
  // -L: Follow redirects
  // -f: Fail on HTTP errors (404, 500) so we can catch them
  // --create-dirs: Automatically creates the folder structure if missing
  // -o: Output file path
  // -H: Add User-Agent to mimic browser
  const curlCommand = `curl -s -L -f --create-dirs -o "${filepath}" "${url}" \
    -H "User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"`;

  try {
    // 6. Execute Download
    await execPromise(curlCommand);

    // 7. Success Handling (Runs only if curl exit code is 0)
    console.log(`Complete`);
    console.log("---");
    
    // Write the trace file with metadata (Success case)
    fs.writeFileSync(traceFilepath, JSON.stringify(metadata));
    
    return filename;

  } catch (error) {
    // 8. Error Handling
    // If curl fails (e.g. 404 Not Found, or Network unreachable), it throws here.
    
    console.log(error);

    // Create a meaningful error message
    const msg = `Request Failed. Curl Exit Code: ${error.code || 'Unknown'} - ${error.message} !!`;
    
    // Write the error to the trace file (matching your original logic)
    fs.writeFileSync(traceFilepath, msg);
    
    // Re-throw so the calling loop knows it failed
    // throw new Error(`Got error: ${msg}`);
  }
};

getDocs().then(async (docs) => {
  const nbDocs = Object.entries(docs).length;
  console.log("Number of docs", nbDocs);
  let i = 0;
  for (const doc in docs) {
    if (docs[doc].folder) {
      fs.mkdirSync(`./documents/${docs[doc].folder}`, { recursive: true });
    }
    await downloadDoc(doc, docs[doc].folder, docs[doc].metadata);
    i++;
    console.log(`${i}/${nbDocs}`);
  }
});
