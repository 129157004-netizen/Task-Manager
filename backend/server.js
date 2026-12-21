require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { Pool } = require("pg");

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured");
}

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false
    }
});

function getDateKey(date = new Date()) {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(date);
}

function parseDate(dateKey) {
    return new Date(dateKey + "T00:00:00Z");
}

function addDays(date, days) {
    const result = new Date(date);
    result.setUTCDate(result.getUTCDate() + days);
    return result;
}

function addMonthsClamped(date, months) {
    const day = date.getUTCDate();

    const result = new Date(Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth() + months,
        1
    ));

    const lastDay = new Date(Date.UTC(
        result.getUTCFullYear(),
        result.getUTCMonth() + 1,
        0
    )).getUTCDate();

    result.setUTCDate(Math.min(day, lastDay));
    return result;
}

async function getAppStartDate() {
    const result = await pool.query(
        "SELECT value FROM settings WHERE key = $1",
        ["appStartDate"]
    );

    if (result.rows.length > 0) {
        return result.rows[0].value;
    }

    const today = getDateKey();

    await pool.query(
        `INSERT INTO settings (key, value)
         VALUES ($1, $2)
         ON CONFLICT (key) DO NOTHING`,
        ["appStartDate", today]
    );

    const saved = await pool.query(
        "SELECT value FROM settings WHERE key = $1",
        ["appStartDate"]
    );

    return saved.rows[0].value;
}

async function checkNewDay() {
    const today = getDateKey();

    const result = await pool.query(
        "SELECT value FROM settings WHERE key = $1",
        ["lastTaskDate"]
    );

    if (result.rows.length === 0) {
        await pool.query(
            `INSERT INTO settings (key, value)
             VALUES ($1, $2)
             ON CONFLICT (key) DO NOTHING`,
            ["lastTaskDate", today]
        );
        return;
    }

    if (result.rows[0].value !== today) {
        await pool.query(
            "UPDATE tasks SET completed = FALSE"
        );

        await pool.query(
            "UPDATE settings SET value = $1 WHERE key = $2",
            [today, "lastTaskDate"]
        );
    }
}

function getCurrentWeekStart(today, appStartDate) {
    const startDate = parseDate(appStartDate);
    const currentDate = parseDate(getDateKey(today));

    const difference = Math.floor(
        (currentDate - startDate) / 86400000
    );

    const periodNumber = Math.floor(difference / 7);

    return addDays(startDate, periodNumber * 7);
}

function getCurrentMonthStart(today, appStartDate) {
    const startDate = parseDate(appStartDate);
    const currentDate = parseDate(getDateKey(today));

    let monthDifference =
        (currentDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12 +
        currentDate.getUTCMonth() - startDate.getUTCMonth();

    let periodStart = addMonthsClamped(
        startDate,
        monthDifference
    );

    if (periodStart > currentDate) {
        monthDifference--;
        periodStart = addMonthsClamped(
            startDate,
            monthDifference
        );
    }

    return periodStart;
}

function sendError(res, message, error) {
    console.error(message, error);
    res.status(500).json({ message });
}

app.get("/", (req, res) => {
    res.send("TaskFlow Backend is running");
});

app.get("/api/tasks", async (req, res) => {
    try {
        await checkNewDay();

        const result = await pool.query(
            "SELECT id, text, completed FROM tasks ORDER BY id"
        );

        res.json(result.rows.map(task => ({
            id: task.id,
            text: task.text,
            completed: task.completed
        })));
    } catch (error) {
        sendError(res, "Failed to get tasks", error);
    }
});

app.post("/api/tasks", async (req, res) => {
    try {
        const text = String(req.body.text || "").trim();

        if (!text) {
            return res.status(400).json({
                message: "Task text is required"
            });
        }

        const result = await pool.query(
            `INSERT INTO tasks (text, completed)
             VALUES ($1, FALSE)
             RETURNING id, text, completed`,
            [text]
        );

        res.status(201).json(result.rows[0]);
    } catch (error) {
        sendError(res, "Failed to add task", error);
    }
});

app.put("/api/tasks/:id", async (req, res) => {
    try {
        const id = Number(req.params.id);
        const text = String(req.body.text || "").trim();

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                message: "Invalid task ID"
            });
        }

        if (!text) {
            return res.status(400).json({
                message: "Task text is required"
            });
        }

        const result = await pool.query(
            `UPDATE tasks
             SET text = $1
             WHERE id = $2
             RETURNING id, text, completed`,
            [text, id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "Task not found"
            });
        }

        res.json(result.rows[0]);
    } catch (error) {
        sendError(res, "Failed to edit task", error);
    }
});

app.delete("/api/tasks/:id", async (req, res) => {
    const client = await pool.connect();

    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                message: "Invalid task ID"
            });
        }

        await client.query("BEGIN");

        const task = await client.query(
            "SELECT id FROM tasks WHERE id = $1",
            [id]
        );

        if (task.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({
                message: "Task not found"
            });
        }

        await client.query(
            "DELETE FROM completion_history WHERE task_id = $1",
            [id]
        );

        await client.query(
            "DELETE FROM tasks WHERE id = $1",
            [id]
        );

        await client.query("COMMIT");

        res.json({ message: "Task deleted" });
    } catch (error) {
        await client.query("ROLLBACK");
        sendError(res, "Failed to delete task", error);
    } finally {
        client.release();
    }
});

app.put("/api/tasks/:id/toggle", async (req, res) => {
    const client = await pool.connect();

    try {
        await checkNewDay();

        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                message: "Invalid task ID"
            });
        }

        await client.query("BEGIN");

        const result = await client.query(
            `SELECT id, text, completed
             FROM tasks
             WHERE id = $1
             FOR UPDATE`,
            [id]
        );

        if (result.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({
                message: "Task not found"
            });
        }

        const task = result.rows[0];
        const today = getDateKey();

        if (!task.completed) {
            await client.query(
                "UPDATE tasks SET completed = TRUE WHERE id = $1",
                [id]
            );

            await client.query(
                `INSERT INTO completion_history (task_id, date)
                 VALUES ($1, $2)`,
                [id, today]
            );
        } else {
            await client.query(
                "UPDATE tasks SET completed = FALSE WHERE id = $1",
                [id]
            );

            await client.query(
                `DELETE FROM completion_history
                 WHERE task_id = $1 AND date = $2`,
                [id, today]
            );
        }

        const updated = await client.query(
            `SELECT id, text, completed
             FROM tasks
             WHERE id = $1`,
            [id]
        );

        await client.query("COMMIT");

        res.json(updated.rows[0]);
    } catch (error) {
        await client.query("ROLLBACK");
        sendError(res, "Failed to toggle task", error);
    } finally {
        client.release();
    }
});

app.get("/api/stats", async (req, res) => {
    try {
        await checkNewDay();

        const today = new Date();
        const todayKey = getDateKey(today);
        const appStartDate = await getAppStartDate();

        const startOfWeek = getCurrentWeekStart(
            today,
            appStartDate
        );

        const endOfWeek = addDays(startOfWeek, 6);

        const startOfMonth = getCurrentMonthStart(
            today,
            appStartDate
        );

        const endOfMonth = addDays(
            addMonthsClamped(startOfMonth, 1),
            -1
        );

        const totalResult = await pool.query(
            "SELECT COUNT(*) FROM completion_history"
        );

        const todayResult = await pool.query(
            "SELECT COUNT(*) FROM completion_history WHERE date = $1",
            [todayKey]
        );

        const weekResult = await pool.query(
            `SELECT COUNT(*) FROM completion_history
             WHERE date BETWEEN $1 AND $2`,
            [
                getDateKey(startOfWeek),
                getDateKey(endOfWeek)
            ]
        );

        const monthResult = await pool.query(
            `SELECT COUNT(*) FROM completion_history
             WHERE date BETWEEN $1 AND $2`,
            [
                getDateKey(startOfMonth),
                getDateKey(endOfMonth)
            ]
        );

        res.json({
            totalStars: Number(totalResult.rows[0].count),
            todayStars: Number(todayResult.rows[0].count),
            weekStars: Number(weekResult.rows[0].count),
            monthStars: Number(monthResult.rows[0].count),
            appStartDate
        });
    } catch (error) {
        sendError(res, "Failed to get statistics", error);
    }
});

async function startServer() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                text TEXT NOT NULL,
                completed BOOLEAN DEFAULT FALSE
            );

            CREATE TABLE IF NOT EXISTS completion_history (
                id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                task_id INTEGER NOT NULL,
                date DATE NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
        `);

        await getAppStartDate();
        await checkNewDay();

        app.listen(PORT, () => {
            console.log(`TaskFlow Backend is running on port ${PORT}`);
        });
    } catch (error) {
        console.error("Failed to start TaskFlow:", error);
        process.exit(1);
    }
}

startServer();
