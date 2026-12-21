package com.moneta.expensetracker;

import static org.junit.Assert.*;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.charset.StandardCharsets;
import org.junit.Test;

public class AssetTest {
    @Test public void shipsOfflineClientAndProductionEndpoint() throws Exception {
        Path root = Paths.get("src", "main", "assets");
        String config = new String(Files.readAllBytes(root.resolve("capacitor.config.json")), StandardCharsets.UTF_8);
        assertFalse(config.contains("\"server\""));
        assertTrue(config.contains("com.moneta.expensetracker"));
        Path client = root.resolve("public");
        for (String name : new String[]{"index.html", "script.js", "finance.js", "logo.png", "eng.traineddata.gz"}) {
            assertTrue(name, Files.size(client.resolve(name)) > 0);
        }
        assertTrue(new String(Files.readAllBytes(client.resolve("config.js")), StandardCharsets.UTF_8).contains("https://moneta-d4t.pages.dev"));
    }
}
