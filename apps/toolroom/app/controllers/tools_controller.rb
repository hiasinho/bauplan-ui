# frozen_string_literal: true

# The tool catalogue. Everyone on the desk can browse it; only managers change it.
class ToolsController < ApplicationController
  STATUSES = %w[available on_loan in_repair retired].freeze

  before_action :require_manager, only: %i[new create edit update]
  before_action :set_tool, only: %i[show edit update]

  def index
    @query = params[:q].to_s.strip
    @status = params[:status].to_s.presence_in(STATUSES)

    tools = @status ? Tool.with_status(@status) : Tool.all
    if @query.present?
      pattern = "%#{Tool.sanitize_sql_like(@query)}%"
      tools = tools.where(
        "tools.name LIKE :q ESCAPE '\\' OR tools.code LIKE :q ESCAPE '\\' OR tools.category LIKE :q ESCAPE '\\'",
        q: pattern
      )
    end
    @tools = tools.includes(:current_loan, :current_repair).order(:name, :code).to_a
  end

  def show
    @loans = @tool.loans.includes(:member).order(checked_out_on: :desc, id: :desc).to_a
    @repairs = @tool.repairs.order(opened_on: :desc, id: :desc).to_a
  end

  def new
    @tool = Tool.new
  end

  def create
    @tool = Tool.new(tool_params)
    if @tool.save
      redirect_to tool_path(@tool), notice: "Tool added.", status: :see_other
    else
      render :new, status: 422
    end
  end

  def edit
  end

  def update
    if @tool.update(tool_params)
      redirect_to tool_path(@tool), notice: "Changes saved.", status: :see_other
    else
      render :edit, status: 422
    end
  end

  private

  def set_tool
    @tool = Tool.find(params[:id])
  end

  def tool_params
    params.expect(tool: %i[name code category notes retired])
  end
end
