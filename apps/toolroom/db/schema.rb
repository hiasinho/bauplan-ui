# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.
#
# This file is the source Rails uses to define your schema when running `bin/rails
# db:schema:load`. When creating a new database, `bin/rails db:schema:load` tends to
# be faster and is potentially less error prone than running all of your
# migrations from scratch. Old migrations may fail to apply correctly if those
# migrations use external dependencies or application code.
#
# It's strongly recommended that you check this file into your version control system.

ActiveRecord::Schema[8.1].define(version: 2026_12_26_000001) do
  create_table "loans", force: :cascade do |t|
    t.integer "tool_id", null: false
    t.integer "member_id", null: false
    t.integer "operator_id", null: false
    t.date "checked_out_on", null: false
    t.date "due_on", null: false
    t.date "returned_on"
    t.text "return_note"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["due_on"], name: "index_loans_on_open_due_on", where: "returned_on IS NULL"
    t.index ["member_id"], name: "index_loans_on_member_id"
    t.index ["operator_id"], name: "index_loans_on_operator_id"
    t.index ["tool_id"], name: "index_loans_on_open_tool", unique: true, where: "returned_on IS NULL"
    t.index ["tool_id"], name: "index_loans_on_tool_id"
    t.check_constraint "due_on >= checked_out_on", name: "loans_due_after_checkout"
    t.check_constraint "returned_on IS NULL OR returned_on >= checked_out_on", name: "loans_returned_after_checkout"
  end

  create_table "members", force: :cascade do |t|
    t.string "name", null: false
    t.string "email", null: false
    t.string "phone"
    t.text "notes"
    t.boolean "suspended", default: false, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index "lower(email)", name: "index_members_on_lower_email", unique: true
    t.index ["name"], name: "index_members_on_name"
  end

  create_table "operators", force: :cascade do |t|
    t.string "name", null: false
    t.string "email", null: false
    t.string "password_digest", null: false
    t.boolean "manager", default: false, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index "lower(email)", name: "index_operators_on_lower_email", unique: true
  end

  create_table "repairs", force: :cascade do |t|
    t.integer "tool_id", null: false
    t.integer "operator_id", null: false
    t.text "issue", null: false
    t.date "opened_on", null: false
    t.date "completed_on"
    t.text "resolution"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["operator_id"], name: "index_repairs_on_operator_id"
    t.index ["tool_id"], name: "index_repairs_on_open_tool", unique: true, where: "completed_on IS NULL"
    t.index ["tool_id"], name: "index_repairs_on_tool_id"
    t.check_constraint "completed_on IS NULL OR completed_on >= opened_on", name: "repairs_completed_after_opening"
  end

  create_table "tools", force: :cascade do |t|
    t.string "code", null: false
    t.string "name", null: false
    t.string "category", null: false
    t.text "notes"
    t.boolean "retired", default: false, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index "lower(code)", name: "index_tools_on_lower_code", unique: true
    t.index ["name"], name: "index_tools_on_name"
  end

  add_foreign_key "loans", "members"
  add_foreign_key "loans", "operators"
  add_foreign_key "loans", "tools"
  add_foreign_key "repairs", "operators"
  add_foreign_key "repairs", "tools"
end
