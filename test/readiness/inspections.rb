# frozen_string_literal: true

ActiveRecord::Schema.define do
  create_table :inspections do |t|
    t.string :result, null: false
    t.string :trade, :note
  end
end

class Inspection < ActiveRecord::Base
  RESULTS = {"release" => "Release", "hold" => "Hold for repair"}.freeze
  TRADES = ["Glazing", "Metalwork", "Waterproofing"].freeze

  validates :result, inclusion: {in: RESULTS.keys}
  validates :trade, inclusion: {in: TRADES, message: "must be assigned for a repair"}, if: -> { result == "hold" }
end

Inspection.create!(result: "release", note: "Sill drains freely after the hose test.")

BauplanUI.register_icon("sill-check", path: "M3 4v16h18M7 4v12h14M11 8l3 3 6-7")

BauplanUI.register :inspection_stamp, kind: :inspection, fits: :content,
  description: "Fabrication release or repair assignment from the saved site inspection.",
  required: {inspection: {ruby: Inspection}}, optional: BauplanUI::BASE do |n|
  record = n.fetch(:inspection)
  p(**attrs(n)) do
    strong { plain record.result == "hold" ? "On hold · #{record.trade}" : "Released for installation" }
    if record.note.present?
      br
      plain record.note
    end
  end
end

class InspectionsController < ReadinessController
  protect_from_forgery with: :exception
  before_action { @inspection = Inspection.first! }

  def show
    @saved = @inspection
  end

  def update
    input = params.expect(inspection: %i[result trade note])
    # The unenhanced form always submits the trade. Keep the last assignment when releasing.
    input.delete(:trade) unless input[:result] == "hold"
    if @inspection.update(input)
      redirect_to root_path, status: :see_other, notice: "Inspection saved"
    else
      @saved = Inspection.find(@inspection.id)
      render :show, formats: :html, status: :unprocessable_content
    end
  end
end

Rails.application.routes.draw do
  root "inspections#show"
  patch "/inspection", to: "inspections#update", as: :inspection
end
