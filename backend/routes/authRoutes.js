const router = require("express").Router();
const {
  registerUser,
  loginUser,
  getMe,
  updateAvatar
} = require("../controllers/authController");
const { protect } = require("../middleware/authMiddleware");

router.post("/register", registerUser);
router.post("/login", loginUser);
router.get("/me", protect, getMe);
router.patch("/avatar", protect, updateAvatar);

module.exports = router;
